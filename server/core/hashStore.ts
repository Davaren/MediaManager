import * as fs from 'fs';
import * as path from 'path';
import { readJson } from '../../src/shared/jsonStore';
import type {
  HashBatchEntry,
  HashEntry,
  HashStore as IHashStore,
  HashUpsertOptions,
  PhotoHashMeta,
  PhotoHashRow,
} from '../../src/shared/hashStore.types';
import { dhashHexToInt, dhashIntToHex } from '../../src/shared/dhashCodec';
import { userDataFile } from './paths';
import { openWritableDatabase, type WritableDb, type WritableStatement } from './sqlite/writableDb';

export type { HashEntry } from '../../src/shared/hashStore.types';

const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS photo_hashes (
  photo_id    TEXT PRIMARY KEY,
  location_id TEXT NOT NULL,
  size        INTEGER NOT NULL,
  mtime_ms    INTEGER NOT NULL,
  kind        TEXT NOT NULL,
  sha256      TEXT,
  dhash       INTEGER
);
CREATE INDEX IF NOT EXISTS idx_sha256 ON photo_hashes(sha256) WHERE sha256 IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_dhash_bucket ON photo_hashes((dhash >> 52)) WHERE dhash IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_size ON photo_hashes(size);
CREATE INDEX IF NOT EXISTS idx_location ON photo_hashes(location_id);
`;

const HASH_FLUSH_INTERVAL = 25;

function isSqliteCorruptError(err: unknown): boolean {
  const message = err instanceof Error ? err.message : String(err);
  return /malformed|corrupt|not a database/i.test(message);
}

function rowToEntry(row: Record<string, unknown> | undefined): HashEntry | undefined {
  if (!row) return undefined;
  const entry: HashEntry = {};
  if (typeof row.sha256 === 'string') entry.sha256 = row.sha256;
  if (row.dhash != null && row.dhash !== '') {
    const n = typeof row.dhash === 'bigint' ? row.dhash : Number(row.dhash);
    entry.dhash = dhashIntToHex(n);
  }
  if (!entry.sha256 && !entry.dhash) return undefined;
  return entry;
}

function rowToPhotoHashRow(row: Record<string, unknown>): PhotoHashRow {
  const entry = rowToEntry(row) ?? {};
  return {
    photoId: String(row.photo_id),
    locationId: String(row.location_id),
    size: Number(row.size),
    mtimeMs: Number(row.mtime_ms),
    kind: String(row.kind),
    ...entry,
  };
}

export class HashStore implements IHashStore {
  private readonly dbPath: string;
  private readonly legacyJsonPath: string;
  private db: WritableDb;
  private writesSinceFlush = 0;

  private stmtGet?: WritableStatement;
  private stmtUpsert?: WritableStatement;
  private stmtSyncMeta?: WritableStatement;
  private stmtClearHashes?: WritableStatement;
  private stmtDelete?: WritableStatement;

  private invalidateCachedStatements(): void {
    this.stmtGet = undefined;
    this.stmtUpsert = undefined;
    this.stmtSyncMeta = undefined;
    this.stmtClearHashes = undefined;
    this.stmtDelete = undefined;
  }

  private rebuildDatabase(): void {
    try {
      this.db.close();
    } catch {
      /* ignore */
    }
    const backup = `${this.dbPath}.corrupt-${Date.now()}`;
    try {
      if (fs.existsSync(this.dbPath)) fs.renameSync(this.dbPath, backup);
      for (const suffix of ['-wal', '-shm']) {
        const sidecar = `${this.dbPath}${suffix}`;
        if (fs.existsSync(sidecar)) fs.unlinkSync(sidecar);
      }
    } catch {
      /* ignore — fresh file will be created below */
    }
    this.invalidateCachedStatements();
    this.db = openWritableDatabase(this.dbPath);
    this.db.exec(SCHEMA_SQL);
    console.warn(`[PhotoManager] Recreated corrupt hash database (backup: ${path.basename(backup)})`);
  }

  constructor(options?: { dbPath?: string; legacyJsonPath?: string }) {
    this.dbPath = options?.dbPath ?? userDataFile('hashes.db');
    this.legacyJsonPath = options?.legacyJsonPath ?? userDataFile('hashes.json');
    this.db = openWritableDatabase(this.dbPath);
    this.db.exec(SCHEMA_SQL);
    this.migrateFromLegacyJsonIfNeeded();
  }

  private getStmtGet(): WritableStatement {
    if (!this.stmtGet) {
      this.stmtGet = this.db.prepare(
        'SELECT sha256, dhash, size, mtime_ms FROM photo_hashes WHERE photo_id = ?',
      );
    }
    return this.stmtGet;
  }

  private getStmtUpsert(): WritableStatement {
    if (!this.stmtUpsert) {
      this.stmtUpsert = this.db.prepare(
        `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(photo_id) DO UPDATE SET
           location_id = excluded.location_id,
           size = excluded.size,
           mtime_ms = excluded.mtime_ms,
           kind = excluded.kind,
           sha256 = COALESCE(excluded.sha256, photo_hashes.sha256),
           dhash = COALESCE(excluded.dhash, photo_hashes.dhash)`,
      );
    }
    return this.stmtUpsert;
  }

  private getStmtSyncMeta(): WritableStatement {
    if (!this.stmtSyncMeta) {
      this.stmtSyncMeta = this.db.prepare(
        `INSERT INTO photo_hashes (photo_id, location_id, size, mtime_ms, kind, sha256, dhash)
         VALUES (?, ?, ?, ?, ?, NULL, NULL)
         ON CONFLICT(photo_id) DO UPDATE SET
           location_id = excluded.location_id,
           size = excluded.size,
           mtime_ms = excluded.mtime_ms,
           kind = excluded.kind`,
      );
    }
    return this.stmtSyncMeta;
  }

  private migrateFromLegacyJsonIfNeeded(): void {
    if (!fs.existsSync(this.legacyJsonPath)) return;
    if (fs.existsSync(this.dbPath) && this.countRows() > 0) {
      this.archiveLegacyJson();
      return;
    }

    const legacy = readJson<{ hashes: Record<string, HashEntry> }>(this.legacyJsonPath, {
      hashes: {},
    });
    const insert = this.getStmtUpsert();

    this.db.transaction(() => {
      for (const [photoId, entry] of Object.entries(legacy.hashes)) {
        if (!entry.sha256 && !entry.dhash) continue;
        const dhashInt = entry.dhash ? Number(dhashHexToInt(entry.dhash)) : null;
        insert.run(photoId, '', 0, 0, 'photo', entry.sha256 ?? null, dhashInt);
      }
    });
    this.db.checkpoint();
    this.archiveLegacyJson();
  }

  private archiveLegacyJson(): void {
    const archived = `${this.legacyJsonPath}.migrated`;
    if (!fs.existsSync(archived)) {
      try {
        fs.renameSync(this.legacyJsonPath, archived);
      } catch {
        /* already archived or missing */
      }
    }
  }

  private countRows(): number {
    const row = this.db.prepare('SELECT COUNT(*) AS c FROM photo_hashes').get();
    return Number(row?.c ?? 0);
  }

  get(id: string, meta?: Pick<PhotoHashMeta, 'size' | 'mtimeMs'>): HashEntry | undefined {
    const row = this.getStmtGet().get(id);
    if (!row) return undefined;
    if (meta) {
      if (Number(row.size) !== meta.size || Number(row.mtime_ms) !== meta.mtimeMs) {
        return undefined;
      }
    }
    return rowToEntry(row);
  }

  loadHashMapForCandidates(
    candidates: Array<{ id: string; size: number; mtimeMs: number }>,
  ): Map<string, HashEntry> {
    const map = new Map<string, HashEntry>();
    if (candidates.length === 0) return map;
    const CHUNK = 500;
    for (let i = 0; i < candidates.length; i += CHUNK) {
      const chunk = candidates.slice(i, i + CHUNK);
      const placeholders = chunk.map(() => '?').join(',');
      const rows = this.db
        .prepare(
          `SELECT photo_id, sha256, dhash, size, mtime_ms FROM photo_hashes WHERE photo_id IN (${placeholders})`,
        )
        .all(...chunk.map((c) => c.id)) as Array<{
        photo_id: string;
        sha256: string | null;
        dhash: string | null;
        size: number;
        mtime_ms: number;
      }>;
      const byId = new Map(rows.map((r) => [r.photo_id, r]));
      for (const c of chunk) {
        const row = byId.get(c.id);
        if (!row) continue;
        if (Number(row.size) !== c.size || Number(row.mtime_ms) !== c.mtimeMs) continue;
        const entry = rowToEntry(row);
        if (entry) map.set(c.id, entry);
      }
    }
    return map;
  }

  findPhotoIdsWithDuplicateSizes(locationIds: string[]): Set<string> {
    const result = new Set<string>();
    if (locationIds.length === 0) return result;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT photo_id FROM photo_hashes
         WHERE location_id IN (${placeholders})
           AND size IN (
             SELECT size FROM photo_hashes
             WHERE location_id IN (${placeholders})
             GROUP BY size HAVING COUNT(*) > 1
           )`,
      )
      .all(...locationIds, ...locationIds);
    for (const row of rows) result.add(String(row.photo_id));
    return result;
  }

  findHashWorkItems(locationIds: string[], options: { includeSimilar: boolean }): PhotoHashMeta[] {
    if (locationIds.length === 0) return [];
    const placeholders = locationIds.map(() => '?').join(',');
    const parts: string[] = [
      `SELECT photo_id, location_id, size, mtime_ms, kind FROM photo_hashes
       WHERE location_id IN (${placeholders})
         AND sha256 IS NULL
         AND size IN (
           SELECT size FROM photo_hashes
           WHERE location_id IN (${placeholders})
           GROUP BY size HAVING COUNT(*) > 1
         )`,
    ];
    const params: unknown[] = [...locationIds, ...locationIds];
    if (options.includeSimilar) {
      parts.push(
        `SELECT photo_id, location_id, size, mtime_ms, kind FROM photo_hashes
         WHERE location_id IN (${placeholders})
           AND dhash IS NULL
           AND kind NOT IN ('video', 'audio')`,
      );
      params.push(...locationIds);
    }
    const sql = parts.join(' UNION ');
    const rows = this.db.prepare(sql).all(...params);
    const seen = new Set<string>();
    const items: PhotoHashMeta[] = [];
    for (const row of rows) {
      const photoId = String(row.photo_id);
      if (seen.has(photoId)) continue;
      seen.add(photoId);
      items.push({
        photoId,
        locationId: String(row.location_id),
        size: Number(row.size),
        mtimeMs: Number(row.mtime_ms),
        kind: String(row.kind),
      });
    }
    return items;
  }

  syncMeta(meta: PhotoHashMeta): void {
    this.getStmtSyncMeta().run(
      meta.photoId,
      meta.locationId,
      meta.size,
      meta.mtimeMs,
      meta.kind,
    );
    this.scheduleFlush();
  }

  syncMetaBatch(metas: PhotoHashMeta[]): void {
    const runBatch = (): void => {
      const stmt = this.getStmtSyncMeta();
      this.db.transaction(() => {
        for (const meta of metas) {
          stmt.run(meta.photoId, meta.locationId, meta.size, meta.mtimeMs, meta.kind);
        }
      });
      this.flush();
    };
    try {
      runBatch();
    } catch (err) {
      if (!isSqliteCorruptError(err)) throw err;
      this.rebuildDatabase();
      runBatch();
    }
  }

  set(id: string, entry: Partial<HashEntry>): void {
    const existing = this.db
      .prepare('SELECT location_id, size, mtime_ms, kind FROM photo_hashes WHERE photo_id = ?')
      .get(id);
    if (!existing) return;
    this.applyHashPatch(id, entry);
  }

  upsert(
    id: string,
    patch: Partial<HashEntry>,
    meta: PhotoHashMeta,
    options?: HashUpsertOptions,
  ): void {
    const dhashInt = patch.dhash ? Number(dhashHexToInt(patch.dhash)) : null;
    this.getStmtUpsert().run(
      id,
      meta.locationId,
      meta.size,
      meta.mtimeMs,
      meta.kind,
      patch.sha256 ?? null,
      dhashInt,
    );
    if (!options?.deferFlush) this.scheduleFlush();
  }

  upsertBatch(entries: HashBatchEntry[], options?: HashUpsertOptions): void {
    if (entries.length === 0) return;
    const stmt = this.getStmtUpsert();
    this.db.transaction(() => {
      for (const { id, patch, meta } of entries) {
        const dhashInt = patch.dhash ? Number(dhashHexToInt(patch.dhash)) : null;
        stmt.run(
          id,
          meta.locationId,
          meta.size,
          meta.mtimeMs,
          meta.kind,
          patch.sha256 ?? null,
          dhashInt,
        );
      }
    });
    if (!options?.deferFlush) this.scheduleFlush();
  }

  private applyHashPatch(id: string, patch: Partial<HashEntry>): void {
    const sets: string[] = [];
    const params: unknown[] = [];
    if (patch.sha256 !== undefined) {
      sets.push('sha256 = ?');
      params.push(patch.sha256 ?? null);
    }
    if (patch.dhash !== undefined) {
      sets.push('dhash = ?');
      params.push(patch.dhash ? Number(dhashHexToInt(patch.dhash)) : null);
    }
    if (sets.length === 0) return;
    params.push(id);
    this.db.prepare(`UPDATE photo_hashes SET ${sets.join(', ')} WHERE photo_id = ?`).run(...params);
    this.scheduleFlush();
  }

  remove(id: string): void {
    if (!this.stmtDelete) {
      this.stmtDelete = this.db.prepare('DELETE FROM photo_hashes WHERE photo_id = ?');
    }
    this.stmtDelete.run(id);
    this.scheduleFlush();
  }

  rekey(oldId: string, newId: string): void {
    const row = this.db.prepare('SELECT * FROM photo_hashes WHERE photo_id = ?').get(oldId);
    if (!row) return;
    this.db.transaction(() => {
      this.db.prepare('DELETE FROM photo_hashes WHERE photo_id = ?').run(oldId);
      this.getStmtUpsert().run(
        newId,
        row.location_id,
        row.size,
        row.mtime_ms,
        row.kind,
        row.sha256 ?? null,
        row.dhash ?? null,
      );
    });
    this.scheduleFlush();
  }

  removeByIds(ids: Iterable<string>): void {
    const del = this.db.prepare('DELETE FROM photo_hashes WHERE photo_id = ?');
    this.db.transaction(() => {
      for (const id of ids) del.run(id);
    });
    this.scheduleFlush();
  }

  clearHashesForPhoto(id: string): void {
    if (!this.stmtClearHashes) {
      this.stmtClearHashes = this.db.prepare(
        'UPDATE photo_hashes SET sha256 = NULL, dhash = NULL WHERE photo_id = ?',
      );
    }
    this.stmtClearHashes.run(id);
    this.scheduleFlush();
  }

  forEachInLocations(locationIds: string[], cb: (row: PhotoHashRow) => void): void {
    if (locationIds.length === 0) return;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
         FROM photo_hashes
         WHERE location_id IN (${placeholders})
         ORDER BY photo_id`,
      )
      .all(...locationIds);
    for (const row of rows) cb(rowToPhotoHashRow(row));
  }

  forEachDhashRepresentative(
    locationIds: string[],
    cb: (row: PhotoHashRow & { dhashInt: number }) => void,
  ): void {
    if (locationIds.length === 0) return;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
         FROM photo_hashes
         WHERE location_id IN (${placeholders})
           AND dhash IS NOT NULL
           AND kind NOT IN ('video', 'audio')
         ORDER BY photo_id`,
      )
      .all(...locationIds);
    for (const row of rows) {
      const base = rowToPhotoHashRow(row);
      const dhashInt = Number(row.dhash);
      cb({ ...base, dhashInt });
    }
  }

  findExactDuplicateGroups(locationIds: string[]): Map<string, string[]> {
    const result = new Map<string, string[]>();
    if (locationIds.length === 0) return result;
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT sha256, GROUP_CONCAT(photo_id) AS ids
         FROM photo_hashes
         WHERE location_id IN (${placeholders}) AND sha256 IS NOT NULL
         GROUP BY sha256
         HAVING COUNT(*) > 1`,
      )
      .all(...locationIds);
    for (const row of rows) {
      const sha = String(row.sha256);
      const ids = String(row.ids).split(',');
      result.set(sha, ids);
    }
    return result;
  }

  forEachDhashBucket(
    bucketKey: string,
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): void {
    if (locationIds.length === 0) return;
    const bucket = parseInt(bucketKey, 16);
    const placeholders = locationIds.map(() => '?').join(',');
    const rows = this.db
      .prepare(
        `SELECT photo_id, location_id, size, mtime_ms, kind, sha256, dhash
         FROM photo_hashes
         WHERE location_id IN (${placeholders})
           AND dhash IS NOT NULL
           AND (dhash >> 52) = ?
         ORDER BY photo_id`,
      )
      .all(...locationIds, bucket);
    for (const row of rows) cb(rowToPhotoHashRow(row));
  }

  getIdsInDhashBuckets(bucketKeys: string[], locationIds: string[]): string[] {
    const ids = new Set<string>();
    for (const key of bucketKeys) {
      this.forEachDhashBucket(key, locationIds, (row) => ids.add(row.photoId));
    }
    return [...ids];
  }

  private scheduleFlush(): void {
    this.writesSinceFlush++;
    if (this.writesSinceFlush >= HASH_FLUSH_INTERVAL) {
      this.flush();
    }
  }

  flush(): void {
    this.db.checkpoint();
    this.writesSinceFlush = 0;
    this.invalidateCachedStatements();
  }

  migrateFromRecords(
    photos: Record<string, { sha256?: string; dhash?: string; locationId?: string; size?: number; mtimeMs?: number; kind?: string }>,
  ): number {
    let migrated = 0;
    const upsert = this.getStmtUpsert();

    this.db.transaction(() => {
      for (const [id, photo] of Object.entries(photos)) {
        if (!photo.sha256 && !photo.dhash) continue;
        const dhashInt = photo.dhash ? Number(dhashHexToInt(photo.dhash)) : null;
        upsert.run(
          id,
          photo.locationId ?? '',
          photo.size ?? 0,
          photo.mtimeMs ?? 0,
          photo.kind ?? 'photo',
          photo.sha256 ?? null,
          dhashInt,
        );
        delete photo.sha256;
        delete photo.dhash;
        migrated++;
      }
    });

    if (migrated > 0) this.flush();
    return migrated;
  }

  /** Test helper — close underlying database. */
  close(): void {
    this.db.close();
  }
}
