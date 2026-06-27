import type {
  PhotoChangeScope,
  PhotoMetadata,
  PhotoRecord,
  PhotoSummary,
  PhotosSyncResult,
} from '../../../src/shared/types';
import type { HashStore, PhotoHashMeta } from '../hashStore';
import { mediaKind } from '../scanner';
import { toSummary } from '../photosQuery';
import { getEditUpdatedAt } from '../edits';
import type { HasEditsFn, GetMetadataFn, IndexChangeEntry } from '../store';
import {
  flushLibraryDb,
  getCatalogMeta,
  getLibraryDb,
  scheduleLibraryFlush,
  setCatalogMeta,
} from './libraryDb';
import { upsertPhotoBackupRef } from './backupCatalogSync';
import { PHOTO_SELECT_SQL, photoRecordFromRow, photoRecordOrderSql, type PhotoRecordOrderBy } from './photoRowCodec';
import type { MetadataStoreSqlite } from './metadataStoreSqlite';

type ChangeType = 'add' | 'update' | 'remove';

const CATALOG_REVISION_KEY = 'catalog_revision';
const BATCH_SIZE = 400;
/** Auto-flush deferred hash-meta rows once this many are queued. */
const HASH_META_BATCH = 100;

export class PhotoIndexSqlite {
  readonly hashStore: HashStore;
  private flushTimer: NodeJS.Timeout | null = null;
  private pendingCacheReset = false;
  private _hasEdits: HasEditsFn = () => false;
  private _getMetadata: GetMetadataFn = () => undefined;
  private _metadataStore: MetadataStoreSqlite | null = null;

  private stmtGet: ReturnType<ReturnType<typeof getLibraryDb>['prepare']> | null = null;
  private stmtUpsertPhoto: ReturnType<ReturnType<typeof getLibraryDb>['prepare']> | null = null;
  private stmtDeletePhoto: ReturnType<ReturnType<typeof getLibraryDb>['prepare']> | null = null;
  private stmtInsertChangelog: ReturnType<ReturnType<typeof getLibraryDb>['prepare']> | null = null;
  private pendingHashMeta: PhotoHashMeta[] = [];

  constructor(hashStore: HashStore) {
    this.hashStore = hashStore;
  }

  bindMetadataStore(store: MetadataStoreSqlite): void {
    this._metadataStore = store;
  }

  setHasEditsFn(fn: HasEditsFn): void {
    this._hasEdits = fn;
  }

  setGetMetadataFn(fn: GetMetadataFn): void {
    this._getMetadata = fn;
  }

  getRevision(): number {
    return getCatalogMeta(CATALOG_REVISION_KEY, 0);
  }

  private bumpRevision(): number {
    const next = this.getRevision() + 1;
    setCatalogMeta(CATALOG_REVISION_KEY, next);
    return next;
  }

  private getStmtGet() {
    if (!this.stmtGet) {
      this.stmtGet = getLibraryDb().prepare(`${PHOTO_SELECT_SQL} WHERE p.id = ?`);
    }
    return this.stmtGet;
  }

  private getStmtDeletePhoto() {
    if (!this.stmtDeletePhoto) {
      this.stmtDeletePhoto = getLibraryDb().prepare('DELETE FROM photos WHERE id = ?');
    }
    return this.stmtDeletePhoto;
  }

  private getStmtInsertChangelog() {
    if (!this.stmtInsertChangelog) {
      this.stmtInsertChangelog = getLibraryDb().prepare(
        `INSERT INTO sync_changelog (revision, type, photo_id, change_hints)
         VALUES (?, ?, ?, ?)
         ON CONFLICT(revision, photo_id) DO UPDATE SET
           type = excluded.type,
           change_hints = excluded.change_hints`,
      );
    }
    return this.stmtInsertChangelog;
  }

  private rowToRecord(row: Record<string, unknown>): PhotoRecord {
    const backupRow =
      row.file_id != null
        ? {
            file_id: String(row.file_id),
            relative_path: String(row.relative_path),
            domain: String(row.domain),
            source: row.source != null ? String(row.source) : null,
            message_context: row.message_context != null ? String(row.message_context) : null,
            protection_class: row.protection_class != null ? Number(row.protection_class) : null,
            wrapped_key_b64: row.wrapped_key_b64 != null ? String(row.wrapped_key_b64) : null,
          }
        : null;
    return photoRecordFromRow(row as Parameters<typeof photoRecordFromRow>[0], backupRow);
  }

  private summaryExtras(id: string): { hasEdits: boolean; editUpdatedAt?: number; metadata?: PhotoMetadata } {
    const metadata = this._getMetadata(id);
    const hasEdits = this._hasEdits(id);
    const editUpdatedAt = hasEdits ? getEditUpdatedAt(id) : undefined;
    return {
      hasEdits,
      ...(editUpdatedAt !== undefined ? { editUpdatedAt } : {}),
      ...(metadata ? { metadata } : {}),
    };
  }

  private recordChangelog(
    revision: number,
    type: ChangeType,
    photoId: string,
    changeHints?: PhotoChangeScope[],
  ): void {
    const hints =
      changeHints && changeHints.length > 0 ? JSON.stringify([...new Set(changeHints)]) : null;
    this.getStmtInsertChangelog().run(revision, type, photoId, hints);
    scheduleLibraryFlush();
  }

  get(id: string): PhotoRecord | undefined {
    const row = this.getStmtGet().get(id) as Record<string, unknown> | undefined;
    return row ? this.rowToRecord(row) : undefined;
  }

  getBatch(ids: string[]): PhotoRecord[] {
    if (ids.length === 0) return [];
    const results: PhotoRecord[] = [];
    for (let i = 0; i < ids.length; i += BATCH_SIZE) {
      const chunk = ids.slice(i, i + BATCH_SIZE);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = getLibraryDb()
        .prepare(`${PHOTO_SELECT_SQL} WHERE p.id IN (${placeholders})`)
        .all(...chunk) as Array<Record<string, unknown>>;
      for (const row of rows) results.push(this.rowToRecord(row));
    }
    return results;
  }

  all(): PhotoRecord[] {
    const rows = getLibraryDb().prepare(PHOTO_SELECT_SQL).all() as Array<Record<string, unknown>>;
    return rows.map((row) => this.rowToRecord(row));
  }

  allSummaries(): PhotoSummary[] {
    return this.all().map((p) => toSummary(p, this.summaryExtras(p.id)));
  }

  forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void): void {
    const rows = getLibraryDb()
      .prepare(
        `${PHOTO_SELECT_SQL} WHERE p.location_id = ? ORDER BY ${photoRecordOrderSql('date-desc')}`,
      )
      .all(locationId) as Array<Record<string, unknown>>;
    for (const row of rows) fn(this.rowToRecord(row));
  }

  getIdsByLocation(locationId: string): string[] {
    const rows = getLibraryDb()
      .prepare('SELECT id FROM photos WHERE location_id = ?')
      .all(locationId) as Array<{ id: string }>;
    return rows.map((r) => String(r.id));
  }

  count(): number {
    const row = getLibraryDb().prepare('SELECT COUNT(*) AS c FROM photos').get() as { c: number };
    return Number(row.c);
  }

  *iterPhotoRecords(
    batchSize: number,
    options?: { orderBy?: PhotoRecordOrderBy },
  ): Iterable<PhotoRecord[]> {
    const orderBy = options?.orderBy ?? 'id';
    const orderSql = photoRecordOrderSql(orderBy);
    const BATCH = Math.max(1, batchSize);
    let offset = 0;
    for (;;) {
      const rows = getLibraryDb()
        .prepare(`${PHOTO_SELECT_SQL} ORDER BY ${orderSql} LIMIT ? OFFSET ?`)
        .all(BATCH, offset) as Array<Record<string, unknown>>;
      if (rows.length === 0) return;
      yield rows.map((row) => this.rowToRecord(row));
      offset += rows.length;
      if (rows.length < BATCH) return;
    }
  }

  getLocationCounts(): { total: number; byLocation: Record<string, number> } {
    const rows = getLibraryDb()
      .prepare('SELECT location_id, COUNT(*) AS c FROM photos GROUP BY location_id')
      .all() as Array<{ location_id: string; c: number }>;
    const byLocation: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      byLocation[row.location_id] = Number(row.c);
      total += Number(row.c);
    }
    return { total, byLocation };
  }

  /** Flush hash meta rows queued during a scan batch via deferHashMetaSync. */
  flushPendingHashMetaSync(): void {
    if (this.pendingHashMeta.length === 0) return;
    this.hashStore.syncMetaBatch(this.pendingHashMeta);
    this.pendingHashMeta = [];
  }

  upsert(
    record: PhotoRecord,
    skipChangelog = false,
    changeHints?: PhotoChangeScope[],
    options?: { skipCatalogSync?: boolean; deferHashMetaSync?: boolean },
  ): void {
    if (!record.kind) record.kind = mediaKind(record.ext);
    const existing = this.get(record.id);
    const metadataStore = this._metadataStore;

    getLibraryDb().transaction(() => {
      getLibraryDb()
        .prepare(
          `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
            width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
            live_photo_content_id, capture_taken_ms, capture_source, capture_confidence)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, 'unknown', 'none')
           ON CONFLICT(id) DO UPDATE SET
             location_id = excluded.location_id,
             path = excluded.path,
             name = excluded.name,
             ext = excluded.ext,
             kind = excluded.kind,
             size = excluded.size,
             mtime_ms = excluded.mtime_ms,
             birthtime_ms = excluded.birthtime_ms,
             width = excluded.width,
             height = excluded.height,
             duration_ms = excluded.duration_ms,
             is_live_photo = excluded.is_live_photo,
             live_photo_role = excluded.live_photo_role,
             live_photo_companion_id = excluded.live_photo_companion_id,
             live_photo_content_id = excluded.live_photo_content_id`,
        )
        .run(
          record.id,
          record.locationId,
          record.path,
          record.name,
          record.ext,
          record.kind,
          record.size,
          record.mtimeMs,
          record.birthtimeMs ?? null,
          record.width ?? null,
          record.height ?? null,
          record.durationMs ?? null,
          record.isLivePhoto ? 1 : 0,
          record.livePhotoRole ?? null,
          record.livePhotoCompanionId ?? null,
          record.livePhotoContentId ?? null,
        );

      if (record.backupRef) upsertPhotoBackupRef(record.id, record.backupRef);

      if (metadataStore && !options?.skipCatalogSync) {
        const { syncPhotoCatalogRow } = require('./queryIndex') as typeof import('./queryIndex');
        syncPhotoCatalogRow(record, metadataStore);
      }
    });

    const hashMeta: PhotoHashMeta = {
      photoId: record.id,
      locationId: record.locationId,
      size: record.size,
      mtimeMs: record.mtimeMs,
      kind: record.kind,
    };
    if (options?.deferHashMetaSync) {
      this.pendingHashMeta.push(hashMeta);
      if (this.pendingHashMeta.length >= HASH_META_BATCH) {
        this.flushPendingHashMetaSync();
      }
    } else {
      this.hashStore.syncMeta(hashMeta);
    }

    if (!skipChangelog) {
      const revision = this.bumpRevision();
      this.recordChangelog(revision, existing ? 'update' : 'add', record.id, changeHints);
    }

    this.scheduleFlush();
  }

  remove(id: string, changeHints?: PhotoChangeScope[]): void {
    if (!this.get(id)) return;
    getLibraryDb().transaction(() => {
      this.getStmtDeletePhoto().run(id);
    });
    this.hashStore.remove(id);
    const revision = this.bumpRevision();
    this.recordChangelog(revision, 'remove', id, changeHints);
    this.scheduleFlush();
  }

  removeByLocation(locationId: string): void {
    const ids = this.getIdsByLocation(locationId);
    if (ids.length === 0) return;
    getLibraryDb().transaction(() => {
      for (let i = 0; i < ids.length; i += BATCH_SIZE) {
        const chunk = ids.slice(i, i + BATCH_SIZE);
        const placeholders = chunk.map(() => '?').join(',');
        getLibraryDb()
          .prepare(`DELETE FROM photo_search WHERE photo_id IN (${placeholders})`)
          .run(...chunk);
      }
      getLibraryDb().prepare('DELETE FROM photos WHERE location_id = ?').run(locationId);
    });
    this.hashStore.removeByLocation(locationId);
    this.bumpRevision();
    this.pendingCacheReset = true;
    this.scheduleFlush();
  }

  getChangesSince(sinceRevision: number): ReadonlyArray<IndexChangeEntry> {
    const rows = getLibraryDb()
      .prepare(
        `SELECT revision, type, photo_id, change_hints FROM sync_changelog
         WHERE revision > ? ORDER BY revision ASC`,
      )
      .all(sinceRevision) as Array<{
      revision: number;
      type: ChangeType;
      photo_id: string;
      change_hints: string | null;
    }>;

    return rows.map((row) => {
      const entry: IndexChangeEntry = {
        revision: row.revision,
        type: row.type,
        id: row.photo_id,
      };
      if (row.type !== 'remove') {
        const record = this.get(row.photo_id);
        if (record) entry.summary = toSummary(record, this.summaryExtras(row.photo_id));
      }
      if (row.change_hints) {
        try {
          entry.changeHints = JSON.parse(row.change_hints) as PhotoChangeScope[];
        } catch {
          /* ignore */
        }
      }
      return entry;
    });
  }

  sync(sinceRevision: number): PhotosSyncResult {
    if (this.pendingCacheReset) {
      this.pendingCacheReset = false;
      return {
        revision: this.getRevision(),
        added: [],
        updated: [],
        removed: [],
        resetCache: true,
      };
    }
    const changes = this.getChangesSince(sinceRevision);
    const added: PhotoSummary[] = [];
    const updated: PhotoSummary[] = [];
    const removed: string[] = [];
    const changeHints: Partial<Record<string, PhotoChangeScope[]>> = {};
    for (const c of changes) {
      if (c.type === 'add' && c.summary) added.push(c.summary);
      else if (c.type === 'update' && c.summary) updated.push(c.summary);
      else if (c.type === 'remove') removed.push(c.id);
      if (c.changeHints && c.changeHints.length > 0) {
        changeHints[c.id] = [...new Set([...(changeHints[c.id] ?? []), ...c.changeHints])];
      }
    }
    return {
      revision: this.getRevision(),
      added,
      updated,
      removed,
      ...(Object.keys(changeHints).length > 0 ? { changeHints } : {}),
    };
  }

  private scheduleFlush(): void {
    if (this.flushTimer) clearTimeout(this.flushTimer);
    this.flushTimer = setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.flushTimer) {
      clearTimeout(this.flushTimer);
      this.flushTimer = null;
    }
    flushLibraryDb();
    this.hashStore.flush();
  }
}
