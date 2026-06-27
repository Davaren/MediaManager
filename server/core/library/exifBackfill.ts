import * as fs from 'fs';
import { yieldEventLoop } from '../asyncUtils';
import { getCatalogMeta, getLibraryDb, setCatalogMeta } from './libraryDb';
import { seedFromEmbeddedFile } from './importSeeder';
import { PHOTO_SELECT_SQL, photoRecordFromRow } from './photoRowCodec';

const EXIF_BACKFILL_BATCH = 40;

const PHOTO_ID_BATCH_SQL = `
  SELECT p.id, p.location_id, p.path, p.name, p.ext, p.kind, p.size, p.mtime_ms, p.birthtime_ms,
    p.width, p.height, p.duration_ms, p.is_live_photo, p.live_photo_role, p.live_photo_companion_id,
    p.live_photo_content_id, p.capture_taken_ms, p.capture_source, p.capture_confidence,
    b.file_id, b.relative_path, b.domain, b.source, b.message_context, b.protection_class, b.wrapped_key_b64
  FROM photos p
  LEFT JOIN photo_backup_refs b ON b.photo_id = p.id
  WHERE p.id > ?
  ORDER BY p.id
  LIMIT ?`;

/** One-time EXIF/IPTC backfill for photos in library.db. */
export async function backfillEmbeddedMetadataIfNeeded(): Promise<void> {
  if (getCatalogMeta('exif_backfill_done', 0) === 1) return;

  const db = getLibraryDb();
  const stmt = db.prepare(PHOTO_ID_BATCH_SQL);
  let afterId = '';

  while (true) {
    const rows = stmt.all(afterId, EXIF_BACKFILL_BATCH) as Array<Record<string, unknown>>;
    if (rows.length === 0) break;

    for (const row of rows) {
      const record = photoRecordFromRow(row as Parameters<typeof photoRecordFromRow>[0]);
      if (!record.path) continue;
      try {
        await fs.promises.stat(record.path);
        await seedFromEmbeddedFile({
          photoId: record.id,
          filePath: record.path,
          ext: record.ext,
        });
      } catch {
        /* skip unreadable */
      }
    }

    afterId = String(rows[rows.length - 1]!.id);
    await yieldEventLoop();
  }

  setCatalogMeta('exif_backfill_done', 1);
}
