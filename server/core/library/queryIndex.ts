import type { PhotoRecord } from '../../../src/shared/types';
import { assignedPeopleCount } from '../../../src/shared/assignedPeopleCount';
import { toFtsMatchQuery } from '../../../src/shared/searchIndexCore';
import { intersectSets, unionSets } from '../query/setOps';
import type { PersonMatchMode, QueryFilterIndex, TagMatchMode } from '../query/queryFilterIndex';
import { collectSearchFieldsForRecord } from '../searchFields';
import { rebuildAiSummaryForPhoto } from '../ai/aiSummaryCompute';
import { getFacesStore } from '../ai/facesStore';
import { getMetadataStore } from '../metadata';
import { getLibraryDb, scheduleLibraryFlush } from './libraryDb';
import { resolveEffectiveDate, type DateProvenance } from './provenance';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export class SqliteFilterIndex implements QueryFilterIndex {
  revision = 0;

  getPhotosByPerson(personId: string): Set<string> {
    const rows = getLibraryDb()
      .prepare('SELECT DISTINCT photo_id FROM faces WHERE person_id = ?')
      .all(personId) as Array<{ photo_id: string }>;
    return new Set(rows.map((r) => String(r.photo_id)));
  }

  getPhotosForPersonFilter(personIds: string[], personMatch: PersonMatchMode): Set<string> {
    if (personIds.length === 0) return new Set();
    if (personMatch === 'any') {
      const placeholders = personIds.map(() => '?').join(',');
      const rows = getLibraryDb()
        .prepare(`SELECT DISTINCT photo_id FROM faces WHERE person_id IN (${placeholders})`)
        .all(...personIds) as Array<{ photo_id: string }>;
      return new Set(rows.map((r) => String(r.photo_id)));
    }
    const placeholders = personIds.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(
        `SELECT photo_id FROM faces WHERE person_id IN (${placeholders})
         GROUP BY photo_id HAVING COUNT(DISTINCT person_id) = ?`,
      )
      .all(...personIds, personIds.length) as Array<{ photo_id: string }>;
    return new Set(rows.map((r) => String(r.photo_id)));
  }

  getPhotosForTags(tags: string[], tagMatch: TagMatchMode = 'all'): Set<string> {
    if (tags.length === 0) return new Set();
    const lowered = tags.map((t) => t.toLowerCase());
    if (tagMatch === 'any') {
      const placeholders = lowered.map(() => '?').join(',');
      const rows = getLibraryDb()
        .prepare(
          `SELECT DISTINCT photo_id FROM photo_tags WHERE tag IN (${placeholders}) COLLATE NOCASE`,
        )
        .all(...lowered) as Array<{ photo_id: string }>;
      return new Set(rows.map((r) => String(r.photo_id)));
    }
    const placeholders = lowered.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(
        `SELECT photo_id FROM photo_tags WHERE tag IN (${placeholders}) COLLATE NOCASE
         GROUP BY photo_id HAVING COUNT(DISTINCT tag) = ?`,
      )
      .all(...lowered, lowered.length) as Array<{ photo_id: string }>;
    return new Set(rows.map((r) => String(r.photo_id)));
  }

  getPhotosWithAssignedPeopleCount(count: number): Set<string> {
    const rows = getLibraryDb()
      .prepare('SELECT id FROM photos WHERE assigned_people_count = ?')
      .all(count) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosInRatingRange(min?: number, max?: number): Set<string> {
    if (min === undefined && max === undefined) return new Set();
    const lo = min ?? 1;
    const hi = max ?? 5;
    const rows = getLibraryDb()
      .prepare('SELECT id FROM photos WHERE rating IS NOT NULL AND rating >= ? AND rating <= ?')
      .all(lo, hi) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosForCaptionSearch(query: string): Set<string> {
    const trimmed = query.trim();
    if (!trimmed) return new Set();
    const ftsQuery = toFtsMatchQueryLocal(trimmed);
    if (!ftsQuery) return new Set();

    try {
      const rows = getLibraryDb()
        .prepare('SELECT photo_id FROM photo_search WHERE content MATCH ?')
        .all(ftsQuery) as Array<{ photo_id: string }>;
      return new Set(rows.map((r) => String(r.photo_id)));
    } catch {
      const tokens = trimmed.toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
      if (tokens.length === 0) return new Set();

      const rows = getLibraryDb()
        .prepare(
          `SELECT photo_id, caption, notes FROM photo_metadata
           WHERE caption IS NOT NULL OR notes IS NOT NULL`,
        )
        .all() as Array<{ photo_id: string; caption?: string; notes?: string }>;

      const result = new Set<string>();
      for (const row of rows) {
        const hay = `${row.caption ?? ''} ${row.notes ?? ''}`.toLowerCase();
        if (tokens.every((t) => hay.includes(t))) result.add(String(row.photo_id));
      }
      return result;
    }
  }

  getPhotosWithFaces(): Set<string> {
    const rows = getLibraryDb()
      .prepare('SELECT DISTINCT photo_id FROM faces')
      .all() as Array<{ photo_id: string }>;
    return new Set(rows.map((r) => String(r.photo_id)));
  }

  getDateTakenMs(photoId: string): number | undefined {
    const row = getLibraryDb()
      .prepare('SELECT effective_date_taken_ms FROM photos WHERE id = ?')
      .get(photoId) as { effective_date_taken_ms: number } | undefined;
    return row ? Number(row.effective_date_taken_ms) : undefined;
  }

  getPhotosInDateRange(dateFromMs?: number, dateToMs?: number): Set<string> {
    if (dateFromMs === undefined && dateToMs === undefined) return new Set();
    const clauses: string[] = [];
    const params: number[] = [];
    if (dateFromMs !== undefined) {
      clauses.push('effective_date_taken_ms >= ?');
      params.push(dateFromMs);
    }
    if (dateToMs !== undefined) {
      clauses.push('effective_date_taken_ms <= ?');
      params.push(dateToMs);
    }
    const rows = getLibraryDb()
      .prepare(`SELECT id FROM photos WHERE ${clauses.join(' AND ')}`)
      .all(...params) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  removePhoto(photoId: string): void {
    this.revision++;
  }

  indexPhoto(record: PhotoRecord, metadataStore: MetadataStore): void {
    syncPhotoCatalogRow(record, metadataStore);
    this.revision++;
  }
}

function toFtsMatchQueryLocal(userQuery: string): string {
  return toFtsMatchQuery(userQuery);
}

export class SqliteSearchIndex {
  revision = 0;

  size(): number {
    const row = getLibraryDb().prepare('SELECT COUNT(*) AS c FROM photos').get() as { c: number };
    return Number(row.c);
  }

  search(candidateIds: Iterable<string>, query: string): Set<string> {
    const trimmed = query.trim();
    if (!trimmed) return new Set(candidateIds);
    const candidateSet = new Set(candidateIds);
    if (candidateSet.size === 0) return new Set();

    const ftsQuery = toFtsMatchQueryLocal(trimmed);
    if (!ftsQuery) return new Set();

    try {
      const rows = getLibraryDb()
        .prepare(
          `SELECT photo_id FROM photo_search WHERE content MATCH ?`,
        )
        .all(ftsQuery) as Array<{ photo_id: string }>;
      const result = new Set<string>();
      for (const row of rows) {
        const id = String(row.photo_id);
        if (candidateSet.has(id)) result.add(id);
      }
      return result;
    } catch {
      return fallbackSearch(candidateSet, trimmed);
    }
  }

  removePhoto(photoId: string): void {
    try {
      getLibraryDb().prepare('DELETE FROM photo_search WHERE photo_id = ?').run(photoId);
    } catch {
      /* FTS unavailable */
    }
    this.revision++;
  }

  indexPhoto(photoId: string, _fields: string[]): void {
    rebuildPhotoSearch(photoId);
    this.revision++;
  }
}

function fallbackSearch(candidateSet: Set<string>, query: string): Set<string> {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  const result = new Set<string>();
  for (const id of candidateSet) {
    const row = getLibraryDb()
      .prepare('SELECT name FROM photos WHERE id = ?')
      .get(id) as { name: string } | undefined;
    const hay = (row?.name ?? '').toLowerCase();
    if (tokens.every((t) => hay.includes(t))) result.add(id);
  }
  return result;
}

export interface CatalogSyncDateHints {
  exifDateMs?: number;
  iosDateMs?: number;
  pathDateMs?: number;
  messageDateMs?: number;
}

export function syncPhotoCatalogRow(
  record: PhotoRecord,
  metadataStore: MetadataStore,
  dateHints: CatalogSyncDateHints = {},
): void {
  const metadata = metadataStore.getForSummary(record.id);
  const assignedCount = assignedPeopleCount(getFacesStore().getByPhoto(record.id));
  const rating = metadata?.rating ?? null;

  const existing = getLibraryDb()
    .prepare('SELECT date_provenance FROM photos WHERE id = ?')
    .get(record.id) as { date_provenance?: string } | undefined;

  const effective = resolveEffectiveDate({
    photo: record,
    metadata,
    exifDateMs: dateHints.exifDateMs,
    iosDateMs: dateHints.iosDateMs,
    pathDateMs: dateHints.pathDateMs,
    messageDateMs: dateHints.messageDateMs,
    currentProvenance: existing?.date_provenance as DateProvenance | undefined,
  });
  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
        live_photo_content_id, effective_date_taken_ms, date_provenance, assigned_people_count, rating)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
         live_photo_content_id = excluded.live_photo_content_id,
         effective_date_taken_ms = excluded.effective_date_taken_ms,
         date_provenance = excluded.date_provenance,
         assigned_people_count = excluded.assigned_people_count,
         rating = excluded.rating`,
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
      effective.ms,
      effective.provenance,
      assignedCount,
      rating,
    );

  if (metadata?.tags?.length) {
    getLibraryDb().prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`).run(record.id);
    for (const tag of metadata.tags) {
      getLibraryDb()
        .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`)
        .run(record.id, tag.toLowerCase());
    }
  }

  rebuildPhotoSearch(record.id);
  scheduleLibraryFlush();
}

export function updatePhotoAssignedPeopleCount(photoId: string): void {
  const rows = getLibraryDb()
    .prepare(
      'SELECT DISTINCT person_id FROM faces WHERE photo_id = ? AND person_id IS NOT NULL',
    )
    .all(photoId) as Array<{ person_id: string }>;
  const count = rows.length;
  getLibraryDb()
    .prepare('UPDATE photos SET assigned_people_count = ? WHERE id = ?')
    .run(count, photoId);
  scheduleLibraryFlush();
}

export function updatePhotoRating(photoId: string, rating?: number | null): void {
  getLibraryDb()
    .prepare('UPDATE photos SET rating = ? WHERE id = ?')
    .run(rating ?? null, photoId);
  scheduleLibraryFlush();
}

export function backfillPhotoDenormalizedFields(): number {
  const db = getLibraryDb();
  const photos = db.prepare('SELECT id FROM photos').all() as Array<{ id: string }>;
  const countStmt = db.prepare(
    `SELECT COUNT(DISTINCT person_id) AS c FROM faces
     WHERE photo_id = ? AND person_id IS NOT NULL`,
  );
  const updateStmt = db.prepare(
    'UPDATE photos SET assigned_people_count = ?, rating = ? WHERE id = ?',
  );
  const metadataStore = getMetadataStore();
  let updated = 0;
  for (const { id } of photos) {
    const row = countStmt.get(id) as { c: number };
    const rating = metadataStore.getForSummary(id)?.rating ?? null;
    updateStmt.run(Number(row?.c ?? 0), rating, id);
    updated++;
  }
  scheduleLibraryFlush();
  return updated;
}

function photoRecordFromDb(photoId: string): PhotoRecord | undefined {
  const row = getLibraryDb()
    .prepare(
      `SELECT id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
        live_photo_content_id FROM photos WHERE id = ?`,
    )
    .get(photoId) as Record<string, unknown> | undefined;
  if (!row) return undefined;
  return {
    id: String(row.id),
    locationId: String(row.location_id),
    path: String(row.path ?? ''),
    name: String(row.name ?? ''),
    ext: String(row.ext ?? ''),
    kind: row.kind as PhotoRecord['kind'],
    size: Number(row.size ?? 0),
    mtimeMs: Number(row.mtime_ms ?? 0),
    birthtimeMs: row.birthtime_ms != null ? Number(row.birthtime_ms) : undefined,
    width: row.width != null ? Number(row.width) : undefined,
    height: row.height != null ? Number(row.height) : undefined,
    durationMs: row.duration_ms != null ? Number(row.duration_ms) : undefined,
    isLivePhoto: !!row.is_live_photo,
    livePhotoRole: row.live_photo_role as PhotoRecord['livePhotoRole'],
    livePhotoCompanionId:
      row.live_photo_companion_id != null ? String(row.live_photo_companion_id) : undefined,
    livePhotoContentId:
      row.live_photo_content_id != null ? String(row.live_photo_content_id) : undefined,
  };
}

export function rebuildPhotoSearch(photoId: string): void {
  const record = photoRecordFromDb(photoId);
  if (!record) return;

  const fields = collectSearchFieldsForRecord(record, getMetadataStore());
  const content = fields.filter(Boolean).join(' ').toLowerCase();
  try {
    getLibraryDb().prepare('DELETE FROM photo_search WHERE photo_id = ?').run(photoId);
    getLibraryDb()
      .prepare('INSERT INTO photo_search (photo_id, content) VALUES (?, ?)')
      .run(photoId, content);
  } catch {
    /* FTS unavailable */
  }
}

export function backfillNsfwTagsFromAnalysisFlags(): number {
  const db = getLibraryDb();
  const rows = db
    .prepare(
      `SELECT pa.photo_id AS photo_id
       FROM photo_analysis pa
       LEFT JOIN photo_tags pt
         ON pt.photo_id = pa.photo_id AND pt.tag = 'nsfw' COLLATE NOCASE
       WHERE pa.is_nsfw = 1 AND pa.nsfw_dismissed = 0 AND pt.photo_id IS NULL`,
    )
    .all() as Array<{ photo_id: string }>;
  if (rows.length === 0) return 0;

  const insert = db.prepare(
    `INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, 'nsfw', 'llm')`,
  );
  for (const row of rows) {
    insert.run(String(row.photo_id));
    rebuildPhotoSearch(String(row.photo_id));
  }
  scheduleLibraryFlush();
  return rows.length;
}

export function isPhotoNsfw(photoId: string): boolean {
  const row = getLibraryDb()
    .prepare('SELECT is_nsfw FROM photo_analysis WHERE photo_id = ?')
    .get(photoId) as { is_nsfw: number } | undefined;
  return !!row?.is_nsfw;
}

export function getNsfwPhotoIds(): Set<string> {
  const rows = getLibraryDb()
    .prepare('SELECT photo_id FROM photo_analysis WHERE is_nsfw = 1')
    .all() as Array<{ photo_id: string }>;
  return new Set(rows.map((r) => String(r.photo_id)));
}

/** NSFW-flagged photos that have not been dismissed by the user. */
export function getActiveNsfwPhotoIds(): Set<string> {
  const rows = getLibraryDb()
    .prepare(
      'SELECT photo_id FROM photo_analysis WHERE is_nsfw = 1 AND nsfw_dismissed = 0',
    )
    .all() as Array<{ photo_id: string }>;
  return new Set(rows.map((r) => String(r.photo_id)));
}

/** Clear all NSFW classification state in SQLite (for bulk reset / re-analysis). */
export function resetAllNsfwFlagsInLibrary(): string[] {
  const db = getLibraryDb();
  const rows = db
    .prepare(
      `SELECT photo_id FROM photo_analysis
       WHERE is_nsfw = 1 OR nsfw_dismissed = 1 OR nsfw_score IS NOT NULL OR nsfw_method IS NOT NULL`,
    )
    .all() as Array<{ photo_id: string }>;
  const photoIds = rows.map((r) => String(r.photo_id));
  if (photoIds.length === 0) return photoIds;

  db.prepare(
    `UPDATE photo_analysis
     SET is_nsfw = 0, nsfw_score = NULL, nsfw_method = NULL, nsfw_dismissed = 0
     WHERE is_nsfw = 1 OR nsfw_dismissed = 1 OR nsfw_score IS NOT NULL OR nsfw_method IS NOT NULL`,
  ).run();
  db.prepare(`DELETE FROM photo_tags WHERE tag = 'nsfw' COLLATE NOCASE`).run();

  for (const photoId of photoIds) {
    rebuildPhotoSearch(photoId);
    rebuildAiSummaryForPhoto(photoId);
  }
  return photoIds;
}
