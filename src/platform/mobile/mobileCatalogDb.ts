import type { PhotoMetadata, PhotoMetadataUpdate } from '../../shared/types';
import { defaultDateTakenMs, shouldPopulateDateTaken } from '../../shared/photoDate';
import type { MobileIndexData, MobilePhotoRecord } from './store';
import {
  getMobileCatalogMeta,
  initMobileLibraryDb,
  mobileDbQuery,
  mobileDbRun,
  saveMobileLibraryToStore,
  setMobileCatalogMeta,
} from './mobileLibraryDb';

const CATALOG_REVISION_KEY = 'catalog_revision';
const CATALOG_MIGRATED_KEY = 'catalog_migrated';

function rowToPhoto(row: Record<string, unknown>): MobilePhotoRecord {
  return {
    id: String(row.id),
    locationId: String(row.location_id),
    path: String(row.path ?? ''),
    name: String(row.name ?? ''),
    ext: String(row.ext ?? ''),
    kind: String(row.kind ?? 'photo') as MobilePhotoRecord['kind'],
    size: Number(row.size ?? 0),
    mtimeMs: Number(row.mtime_ms ?? 0),
    birthtimeMs: row.birthtime_ms != null ? Number(row.birthtime_ms) : undefined,
    width: row.width != null ? Number(row.width) : undefined,
    height: row.height != null ? Number(row.height) : undefined,
    durationMs: row.duration_ms != null ? Number(row.duration_ms) : undefined,
    assetUri: String(row.asset_uri ?? ''),
    assetId: String(row.asset_id ?? ''),
  };
}

function rowToMetadata(row: Record<string, unknown>, tags: string[]): PhotoMetadata {
  const meta: PhotoMetadata = {};
  if (row.caption) meta.caption = String(row.caption);
  if (row.notes) meta.notes = String(row.notes);
  if (row.rating != null) meta.rating = Number(row.rating);
  if (row.date_override_ms != null) meta.dateTakenMs = Number(row.date_override_ms);
  if (row.updated_at) meta.updatedAt = Number(row.updated_at);
  if (tags.length > 0) meta.tags = tags;
  return meta;
}

async function loadAllUserTags(): Promise<Map<string, string[]>> {
  const rows = await mobileDbQuery(
    `SELECT photo_id, tag FROM photo_tags WHERE kind = 'user' ORDER BY tag`,
  );
  const byPhoto = new Map<string, string[]>();
  for (const row of rows) {
    const photoId = String(row.photo_id);
    const list = byPhoto.get(photoId) ?? [];
    list.push(String(row.tag));
    byPhoto.set(photoId, list);
  }
  return byPhoto;
}

export async function isMobileCatalogMigrated(): Promise<boolean> {
  await initMobileLibraryDb();
  return (await getMobileCatalogMeta(CATALOG_MIGRATED_KEY, 0)) === 1;
}

export async function loadMobileCatalogFromDb(): Promise<{
  index: MobileIndexData;
  metadata: Record<string, PhotoMetadata>;
}> {
  await initMobileLibraryDb();
  const revision = await getMobileCatalogMeta(CATALOG_REVISION_KEY, 0);
  const photoRows = await mobileDbQuery('SELECT * FROM photos');
  const photos: Record<string, MobilePhotoRecord> = {};
  for (const row of photoRows) {
    const record = rowToPhoto(row);
    photos[record.id] = record;
  }

  const tagsByPhoto = await loadAllUserTags();
  const metadata: Record<string, PhotoMetadata> = {};
  const metaRows = await mobileDbQuery('SELECT * FROM photo_metadata');
  for (const row of metaRows) {
    const photoId = String(row.photo_id);
    const meta = rowToMetadata(row, tagsByPhoto.get(photoId) ?? []);
    if (Object.keys(meta).length > 0) metadata[photoId] = meta;
  }

  for (const [photoId, tags] of tagsByPhoto) {
    if (metadata[photoId] || tags.length === 0) continue;
    metadata[photoId] = { tags };
  }

  return { index: { photos, revision }, metadata };
}

export async function persistMobileCatalog(
  index: MobileIndexData,
  metadata: Record<string, PhotoMetadata>,
): Promise<void> {
  await initMobileLibraryDb();

  const existingIds = new Set(
    (await mobileDbQuery('SELECT id FROM photos')).map((r) => String(r.id)),
  );
  const nextIds = new Set(Object.keys(index.photos));

  for (const id of existingIds) {
    if (!nextIds.has(id)) {
      await mobileDbRun('DELETE FROM photos WHERE id = ?', [id]);
    }
  }

  for (const record of Object.values(index.photos)) {
    const meta = metadata[record.id];
    const dateMs = meta?.dateTakenMs ?? record.mtimeMs;
    await mobileDbRun(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, asset_uri, asset_id, effective_date_taken_ms, rating)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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
         asset_uri = excluded.asset_uri,
         asset_id = excluded.asset_id,
         effective_date_taken_ms = excluded.effective_date_taken_ms,
         rating = excluded.rating`,
      [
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
        record.assetUri,
        record.assetId,
        dateMs,
        meta?.rating ?? null,
      ],
    );

    await persistMobileMetadata(record.id, meta ?? {});
  }

  await setMobileCatalogMeta(CATALOG_REVISION_KEY, index.revision);
  await saveMobileLibraryToStore();
}

async function persistMobileMetadata(photoId: string, meta: PhotoMetadata): Promise<void> {
  const caption = meta.caption?.trim();
  const notes = meta.notes?.trim();
  const tags = meta.tags?.map((t) => t.trim()).filter(Boolean) ?? [];
  const hasMeta =
    caption ||
    notes ||
    tags.length > 0 ||
    (meta.rating != null && meta.rating >= 1) ||
    (meta.dateTakenMs != null && meta.dateTakenMs > 0);

  if (!hasMeta) {
    await mobileDbRun('DELETE FROM photo_metadata WHERE photo_id = ?', [photoId]);
    await mobileDbRun(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`, [photoId]);
    return;
  }

  await mobileDbRun(
    `INSERT INTO photo_metadata (photo_id, caption, notes, rating, date_override_ms, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(photo_id) DO UPDATE SET
       caption = excluded.caption,
       notes = excluded.notes,
       rating = excluded.rating,
       date_override_ms = excluded.date_override_ms,
       updated_at = excluded.updated_at`,
    [
      photoId,
      caption ?? null,
      notes ?? null,
      meta.rating ?? null,
      meta.dateTakenMs ?? null,
      meta.updatedAt ?? Date.now(),
    ],
  );

  await mobileDbRun(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`, [photoId]);
  for (const tag of tags) {
    await mobileDbRun(
      `INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`,
      [photoId, tag.toLowerCase()],
    );
  }
}

export async function bumpMobileCatalogRevision(revision: number): Promise<void> {
  await initMobileLibraryDb();
  await setMobileCatalogMeta(CATALOG_REVISION_KEY, revision);
  await saveMobileLibraryToStore();
}

export async function updateMobileMetadataInDb(
  photoId: string,
  patch: PhotoMetadataUpdate,
  existing: PhotoMetadata,
): Promise<PhotoMetadata> {
  const next: PhotoMetadata = { ...existing, updatedAt: Date.now() };
  if (patch.caption !== undefined) next.caption = patch.caption;
  if (patch.notes !== undefined) next.notes = patch.notes;
  if (patch.tags !== undefined) next.tags = patch.tags;
  if (patch.rating === null) delete next.rating;
  else if (patch.rating !== undefined) next.rating = patch.rating;
  if (patch.dateTakenMs === null) delete next.dateTakenMs;
  else if (patch.dateTakenMs !== undefined) next.dateTakenMs = patch.dateTakenMs;

  await initMobileLibraryDb();
  await persistMobileMetadata(photoId, next);

  const rows = await mobileDbQuery('SELECT mtime_ms FROM photos WHERE id = ?', [photoId]);
  if (rows[0]) {
    const dateMs = next.dateTakenMs ?? Number(rows[0].mtime_ms);
    await mobileDbRun(
      'UPDATE photos SET effective_date_taken_ms = ?, rating = ? WHERE id = ?',
      [dateMs, next.rating ?? null, photoId],
    );
  }

  await saveMobileLibraryToStore();
  return next;
}

export async function migrateMobileCatalogFromPreferences(
  readPrefs: (key: string) => Promise<string | null>,
  archivePrefs: (keys: string[]) => Promise<void>,
): Promise<boolean> {
  if (await isMobileCatalogMigrated()) return false;

  const indexRaw = await readPrefs('mm-index');
  const metadataRaw = await readPrefs('mm-metadata');

  if (indexRaw) {
    try {
      const index = JSON.parse(indexRaw) as MobileIndexData;
      const metadata = metadataRaw
        ? (JSON.parse(metadataRaw) as Record<string, PhotoMetadata>)
        : {};
      await persistMobileCatalog(
        { photos: index.photos ?? {}, revision: index.revision ?? 0 },
        metadata,
      );
    } catch {
      /* start fresh */
    }
  }

  await setMobileCatalogMeta(CATALOG_MIGRATED_KEY, 1);
  await archivePrefs(['mm-index', 'mm-metadata']);
  await saveMobileLibraryToStore();
  return true;
}

export function backfillMobileDateTakenInMemory(
  index: MobileIndexData,
  metadata: Record<string, PhotoMetadata>,
): boolean {
  let changed = false;
  for (const photo of Object.values(index.photos)) {
    if (!shouldPopulateDateTaken(metadata[photo.id])) continue;
    metadata[photo.id] = {
      ...(metadata[photo.id] ?? {}),
      dateTakenMs: defaultDateTakenMs(photo),
      updatedAt: Date.now(),
    };
    changed = true;
  }
  return changed;
}
