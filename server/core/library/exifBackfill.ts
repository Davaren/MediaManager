import * as fs from 'fs';
import { getCatalogMeta, getLibraryDb, setCatalogMeta } from './libraryDb';
import { seedFromEmbeddedFile } from './importSeeder';
import { PHOTO_SELECT_SQL, photoRecordFromRow } from './photoRowCodec';
import { runDeferredBatches } from './deferredBatch';

const EXIF_BACKFILL_BATCH = 40;

/** One-time EXIF/IPTC backfill for photos in library.db. */
export async function backfillEmbeddedMetadataIfNeeded(): Promise<void> {
  if (getCatalogMeta('exif_backfill_done', 0) === 1) return;

  const rows = getLibraryDb().prepare(PHOTO_SELECT_SQL).all() as Array<Record<string, unknown>>;
  await runDeferredBatches(rows, EXIF_BACKFILL_BATCH, async (batch) => {
    for (const row of batch) {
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
  });
  setCatalogMeta('exif_backfill_done', 1);
}
