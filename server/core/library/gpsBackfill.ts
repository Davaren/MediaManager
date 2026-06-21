import * as fs from 'fs';
import { getCatalogMeta, getLibraryDb, setCatalogMeta } from './libraryDb';
import { syncScannedPhotoToLibrary } from './backupCatalogSync';
import { runDeferredBatches } from './deferredBatch';
import { useSqliteCatalog } from './storePlan';
import { PHOTO_SELECT_SQL, photoRecordFromRow } from './photoRowCodec';

const GPS_BACKFILL_BATCH = 40;

/** One-time GPS backfill for photos in library.db. */
export async function backfillGpsMetadataIfNeeded(): Promise<void> {
  if (!useSqliteCatalog()) return;
  if (getCatalogMeta('gps_backfill_done', 0) === 1) return;
  await rerunGpsBackfill();
  setCatalogMeta('gps_backfill_done', 1);
}

export async function rerunGpsBackfill(): Promise<number> {
  if (!useSqliteCatalog()) return 0;
  const rows = getLibraryDb().prepare(PHOTO_SELECT_SQL).all() as Array<Record<string, unknown>>;
  let processed = 0;
  await runDeferredBatches(rows, GPS_BACKFILL_BATCH, async (batch) => {
    for (const row of batch) {
      const record = photoRecordFromRow(row as Parameters<typeof photoRecordFromRow>[0]);
      if (!record.path) continue;
      try {
        await fs.promises.stat(record.path);
        await syncScannedPhotoToLibrary(record, { seedEmbedded: true });
        processed++;
      } catch {
        /* skip */
      }
    }
  });
  return processed;
}
