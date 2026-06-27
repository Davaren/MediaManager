import type { PhotoRecord } from '../../../src/shared/types';
import { assignedPeopleCount } from '../../../src/shared/assignedPeopleCount';
import { toFtsMatchQuery } from '../../../src/shared/searchIndexCore';
import { intersectSets, unionSets } from '../query/setOps';
import type { PersonMatchMode, QueryFilterIndex, TagMatchMode } from '../query/queryFilterIndex';
import type { GeoBounds } from '../../../src/shared/types';
import { collectSearchFieldsForRecord } from '../searchFields';
import { rebuildAiSummaryForPhoto } from '../ai/aiSummaryCompute';
import { getFacesStore } from '../ai/facesStore';
import { getCatalogMeta, getLibraryDb, scheduleLibraryFlush, setCatalogMeta } from './libraryDb';
import { runDeferredBatches } from './deferredBatch';
import { resolveCaptureTaken } from '../capture/resolve';
import type { EmbeddedCaptureHint } from '../../../src/shared/captureTaken';
import { resolveEffectiveGeo, type GeoProvenance } from '../geo/geoProvenance';

import type { MetadataStoreSqlite } from './metadataStoreSqlite';

type MetadataStore = MetadataStoreSqlite;

function lazyMetadataStore(): MetadataStore {
  return (require('../catalogStores') as typeof import('../catalogStores')).getMetadataStore();
}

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
      .prepare('SELECT capture_taken_ms FROM photos WHERE id = ?')
      .get(photoId) as { capture_taken_ms: number | null } | undefined;
    const ms = row?.capture_taken_ms;
    return ms != null && ms > 0 ? Number(ms) : undefined;
  }

  getPhotosInDateRange(dateFromMs?: number, dateToMs?: number): Set<string> {
    if (dateFromMs === undefined && dateToMs === undefined) return new Set();
    const clauses: string[] = [];
    const params: number[] = [];
    if (dateFromMs !== undefined) {
      clauses.push('capture_taken_ms IS NOT NULL AND capture_taken_ms >= ?');
      params.push(dateFromMs);
    }
    if (dateToMs !== undefined) {
      clauses.push('capture_taken_ms IS NOT NULL AND capture_taken_ms <= ?');
      params.push(dateToMs);
    }
    const rows = getLibraryDb()
      .prepare(`SELECT id FROM photos WHERE ${clauses.join(' AND ')}`)
      .all(...params) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosWithGeo(hasGeo: boolean): Set<string> {
    const sql = hasGeo
      ? 'SELECT id FROM photos WHERE gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL'
      : 'SELECT id FROM photos WHERE gps_latitude IS NULL OR gps_longitude IS NULL';
    const rows = getLibraryDb().prepare(sql).all() as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosByPlaceIds(placeIds: string[]): Set<string> {
    if (placeIds.length === 0) return new Set();
    const placeholders = placeIds.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(`SELECT id FROM photos WHERE place_id IN (${placeholders})`)
      .all(...placeIds) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosMatchingPlaceSearch(query: string): Set<string> {
    const trimmed = query.trim();
    if (!trimmed) return new Set();
    const pattern = `%${trimmed.replace(/[%_]/g, '')}%`;
    const rows = getLibraryDb()
      .prepare(
        `SELECT DISTINCT p.id AS id
         FROM photos p
         JOIN geo_places g ON g.id = p.place_id
         WHERE g.country LIKE ? COLLATE NOCASE
            OR g.locality LIKE ? COLLATE NOCASE
            OR g.display_name LIKE ? COLLATE NOCASE
            OR g.admin_area LIKE ? COLLATE NOCASE`,
      )
      .all(pattern, pattern, pattern, pattern) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  getPhotosInGeoBounds(bounds: GeoBounds): Set<string> {
    const rows = getLibraryDb()
      .prepare(
        `SELECT id FROM photos
         WHERE gps_latitude IS NOT NULL AND gps_longitude IS NOT NULL
           AND gps_latitude <= ? AND gps_latitude >= ?
           AND gps_longitude >= ? AND gps_longitude <= ?`,
      )
      .all(bounds.north, bounds.south, bounds.west, bounds.east) as Array<{ id: string }>;
    return new Set(rows.map((r) => String(r.id)));
  }

  removePhoto(photoId: string): void {
    getLibraryDb().prepare('DELETE FROM photos WHERE id = ?').run(photoId);
    scheduleLibraryFlush();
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

export interface CatalogSyncCaptureHints {
  embeddedCapture?: EmbeddedCaptureHint;
  iosDateMs?: number;
  messageDateMs?: number;
  userDateOverride?: boolean;
}

export interface CatalogSyncGpsHints {
  exifGps?: { latitude: number; longitude: number } | null;
  iosGps?: { latitude: number; longitude: number } | null;
}

export function syncPhotoCatalogRow(
  record: PhotoRecord,
  metadataStore: MetadataStore,
  hints: CatalogSyncCaptureHints & CatalogSyncGpsHints = {},
): void {
  const metadata = metadataStore.getForSummary(record.id);
  const assignedCount = assignedPeopleCount(getFacesStore().getByPhoto(record.id));
  const rating = metadata?.rating ?? null;

  const existing = getLibraryDb()
    .prepare(
      'SELECT capture_source, gps_provenance, place_id, gps_latitude, gps_longitude FROM photos WHERE id = ?',
    )
    .get(record.id) as {
    capture_source?: string;
    gps_provenance?: string;
    place_id?: string | null;
    gps_latitude?: number | null;
    gps_longitude?: number | null;
  } | undefined;

  const messageDateMs =
    hints.messageDateMs ?? record.backupRef?.messageContext?.dateMs;

  const capture = resolveCaptureTaken({
    photo: record,
    userDateMs: metadata?.dateTakenMs,
    userDateOverride:
      hints.userDateOverride ?? existing?.capture_source === 'user',
    embedded: hints.embeddedCapture,
    iosDateMs: hints.iosDateMs,
    messageDateMs,
  });

  const effectiveGeo = resolveEffectiveGeo({
    metadata,
    exifGps: hints.exifGps,
    iosGps: hints.iosGps,
    currentProvenance: existing?.gps_provenance as GeoProvenance | undefined,
    gpsCleared: metadata?.gpsCleared,
  });

  let gpsLatitude = effectiveGeo?.latitude ?? null;
  let gpsLongitude = effectiveGeo?.longitude ?? null;
  let gpsProvenance = effectiveGeo?.provenance ?? null;
  if (
    !effectiveGeo &&
    existing?.gps_provenance === 'user' &&
    existing.gps_latitude != null &&
    existing.gps_longitude != null
  ) {
    gpsLatitude = existing.gps_latitude;
    gpsLongitude = existing.gps_longitude;
    gpsProvenance = 'user';
  }

  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
        live_photo_content_id, capture_taken_ms, capture_source, capture_confidence, assigned_people_count, rating,
        gps_latitude, gps_longitude, gps_provenance, place_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
         capture_taken_ms = excluded.capture_taken_ms,
         capture_source = excluded.capture_source,
         capture_confidence = excluded.capture_confidence,
         assigned_people_count = excluded.assigned_people_count,
         rating = excluded.rating,
         gps_latitude = excluded.gps_latitude,
         gps_longitude = excluded.gps_longitude,
         gps_provenance = excluded.gps_provenance,
         place_id = CASE
           WHEN excluded.gps_latitude IS NULL OR excluded.gps_longitude IS NULL THEN NULL
           WHEN photos.gps_latitude IS NOT excluded.gps_latitude
             OR photos.gps_longitude IS NOT excluded.gps_longitude THEN NULL
           ELSE photos.place_id
         END`,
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
      capture.ms,
      capture.source,
      capture.confidence,
      assignedCount,
      rating,
      gpsLatitude,
      gpsLongitude,
      gpsProvenance,
      null,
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

export function backfillPhotoSearchIndex(): number {
  if (getCatalogMeta('search_backfill_done', 0) === 1) return 0;

  const rows = getLibraryDb()
    .prepare('SELECT id FROM photos')
    .all() as Array<{ id: string }>;
  for (const row of rows) {
    rebuildPhotoSearch(String(row.id));
  }
  scheduleLibraryFlush();
  setCatalogMeta('search_backfill_done', 1);
  return rows.length;
}

const SEARCH_BACKFILL_BATCH = 250;

/** Non-blocking search index rebuild — yields between batches to avoid UI lag. */
export function scheduleBackfillPhotoSearchIndex(): Promise<void> {
  if (getCatalogMeta('search_backfill_done', 0) === 1) return Promise.resolve();

  const rows = getLibraryDb()
    .prepare('SELECT id FROM photos')
    .all() as Array<{ id: string }>;
  if (rows.length === 0) {
    setCatalogMeta('search_backfill_done', 1);
    return Promise.resolve();
  }

  let index = 0;
  return new Promise<void>((resolve) => {
    const runBatch = (): void => {
      const end = Math.min(index + SEARCH_BACKFILL_BATCH, rows.length);
      for (; index < end; index++) {
        rebuildPhotoSearch(String(rows[index]!.id));
      }
      if (index < rows.length) {
        setImmediate(runBatch);
        return;
      }
      scheduleLibraryFlush();
      setCatalogMeta('search_backfill_done', 1);
      resolve();
    };
    setImmediate(runBatch);
  });
}

export function backfillPhotoDenormalizedFields(): number {
  if (getCatalogMeta('denormalized_backfill_done', 0) === 1) return 0;

  const result = getLibraryDb()
    .prepare(
      `UPDATE photos SET
        assigned_people_count = (
          SELECT COUNT(DISTINCT person_id) FROM faces
          WHERE photo_id = photos.id AND person_id IS NOT NULL
        ),
        rating = (SELECT rating FROM photo_metadata WHERE photo_id = photos.id)`,
    )
    .run();
  scheduleLibraryFlush();
  setCatalogMeta('denormalized_backfill_done', 1);
  return result.changes;
}

const DENORM_BACKFILL_BATCH = 200;

/** Non-blocking denormalized-field backfill — yields between photo batches. */
export async function scheduleBackfillPhotoDenormalizedFields(): Promise<number> {
  if (getCatalogMeta('denormalized_backfill_done', 0) === 1) return 0;

  const rows = getLibraryDb()
    .prepare('SELECT id FROM photos')
    .all() as Array<{ id: string }>;
  if (rows.length === 0) {
    setCatalogMeta('denormalized_backfill_done', 1);
    return 0;
  }

  const updateOne = getLibraryDb().prepare(
    `UPDATE photos SET
      assigned_people_count = (
        SELECT COUNT(DISTINCT person_id) FROM faces
        WHERE photo_id = photos.id AND person_id IS NOT NULL
      ),
      rating = (SELECT rating FROM photo_metadata WHERE photo_id = photos.id)
     WHERE id = ?`,
  );

  let changes = 0;
  await runDeferredBatches(rows, DENORM_BACKFILL_BATCH, async (batch) => {
    for (const row of batch) {
      const result = updateOne.run(String(row.id));
      changes += result.changes;
    }
  });

  scheduleLibraryFlush();
  setCatalogMeta('denormalized_backfill_done', 1);
  return changes;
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

  const fields = collectSearchFieldsForRecord(record, lazyMetadataStore());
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

/** Keep photo_tags nsfw row in sync with active analysis NSFW state (for search/tag features). */
export function syncNsfwPhotoTag(photoId: string, active: boolean): void {
  const db = getLibraryDb();
  if (active) {
    db.prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, 'nsfw', 'llm')`).run(photoId);
  } else {
    db.prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND tag = 'nsfw' COLLATE NOCASE`).run(photoId);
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

const NSFW_TAG_BACKFILL_BATCH = 100;

/** Non-blocking NSFW tag backfill — yields between photo batches. */
export async function scheduleBackfillNsfwTagsFromAnalysisFlags(): Promise<number> {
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
  await runDeferredBatches(rows, NSFW_TAG_BACKFILL_BATCH, async (batch) => {
    for (const row of batch) {
      insert.run(String(row.photo_id));
      rebuildPhotoSearch(String(row.photo_id));
    }
  });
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
