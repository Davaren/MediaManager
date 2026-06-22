import * as fs from 'fs';
import type { PhotoRecord, PhotoMetadata } from '../../../src/shared/types';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import {
  getCatalogMeta,
  getLibraryDb,
  isCatalogMigrationComplete,
  isLibraryMigrationComplete,
  markCatalogMigrationComplete,
  setCatalogMeta,
} from './libraryDb';
import { ensurePhotoRow } from './ensurePhotoRow';
import { upsertPhotoBackupRef } from './backupCatalogSync';
import { migrateLibraryFromJsonIfNeeded as migrateAiShardsFromJson } from './migrateFromJson';
import { bootMark } from '../../../src/shared/bootLog';

interface MetadataFile {
  entries: Record<string, PhotoMetadata>;
}

interface IndexData {
  photos: Record<string, PhotoRecord>;
  revision?: number;
}

const LEGACY_FILES = [
  'index.json',
  'metadata.json',
  'analysis.json',
  'faces.json',
  'people.json',
] as const;

function archiveLegacyFile(filename: string): void {
  const path = userDataFile(filename);
  if (!fs.existsSync(path)) return;
  const archived = `${path}.migrated`;
  if (fs.existsSync(archived)) return;
  try {
    fs.renameSync(path, archived);
  } catch {
    /* non-fatal */
  }
}

function importCatalogFromJson(): void {
  const index = readJson<IndexData>(userDataFile('index.json'), { photos: {} });
  const metadata = readJson<MetadataFile>(userDataFile('metadata.json'), { entries: {} });
  const db = getLibraryDb();

  db.transaction(() => {
    for (const record of Object.values(index.photos)) {
      const meta = metadata.entries[record.id] ?? null;
      ensurePhotoRow(record.id, record.locationId, record, meta);

      getLibraryDb()
        .prepare(
          `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
            width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
            live_photo_content_id, effective_date_taken_ms, date_provenance)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'mtime')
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
          record.kind ?? 'photo',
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
          record.mtimeMs,
        );

      if (record.backupRef) upsertPhotoBackupRef(record.id, record.backupRef);

      if (meta) {
        getLibraryDb()
          .prepare(
            `INSERT INTO photo_metadata (photo_id, caption, notes, rating, date_override_ms, updated_at,
              caption_source, rating_source, notes_source)
             VALUES (?, ?, ?, ?, ?, ?, 'user', ?, 'user')
             ON CONFLICT(photo_id) DO UPDATE SET
               caption = excluded.caption,
               notes = excluded.notes,
               rating = excluded.rating,
               date_override_ms = excluded.date_override_ms,
               updated_at = excluded.updated_at`,
          )
          .run(
            record.id,
            meta.caption ?? null,
            meta.notes ?? null,
            meta.rating ?? null,
            meta.dateTakenMs ?? null,
            meta.updatedAt ?? Date.now(),
            meta.tags?.length ? 'user' : null,
          );

        getLibraryDb()
          .prepare(`DELETE FROM photo_tags WHERE photo_id = ? AND kind = 'user'`)
          .run(record.id);
        for (const tag of meta.tags ?? []) {
          getLibraryDb()
            .prepare(`INSERT OR IGNORE INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`)
            .run(record.id, tag.toLowerCase());
        }
      }
    }

    const revision = index.revision ?? 0;
    if (revision > 0) setCatalogMeta('catalog_revision', revision);
  });
}

export function migrateCatalogFromJsonIfNeeded(): void {
  if (isCatalogMigrationComplete()) return;

  bootMark('catalog:migrate-json:start');
  const hasLegacyIndex = fs.existsSync(userDataFile('index.json'));
  let imported = 0;

  if (hasLegacyIndex) {
    const index = readJson<IndexData>(userDataFile('index.json'), { photos: {} });
    imported = Object.keys(index.photos).length;
    importCatalogFromJson();
  }

  if (!isLibraryMigrationComplete()) {
    migrateAiShardsFromJson({ skipPhotos: hasLegacyIndex });
  }

  markCatalogMigrationComplete();

  for (const file of LEGACY_FILES) archiveLegacyFile(file);
  bootMark('catalog:migrate-json:done', { imported });
}

export function catalogRevision(): number {
  return getCatalogMeta('catalog_revision', 0);
}
