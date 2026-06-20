import * as fs from 'fs';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import type { PhotoRecord } from '../../../src/shared/types';
import { getCatalogMeta, setCatalogMeta } from './libraryDb';
import { getMetadataStore } from '../metadata';
import { syncScannedPhotoToLibrary } from './backupCatalogSync';
import { useSqliteLibrary } from './storePlan';

interface IndexData {
  photos: Record<string, PhotoRecord>;
}

/** One-time GPS backfill for photos already in index.json. */
export async function backfillGpsMetadataIfNeeded(): Promise<void> {
  if (!useSqliteLibrary()) return;
  if (getCatalogMeta('gps_backfill_done', 0) === 1) return;
  await rerunGpsBackfill();
  setCatalogMeta('gps_backfill_done', 1);
}

export async function rerunGpsBackfill(): Promise<number> {
  if (!useSqliteLibrary()) return 0;
  const index = readJson<IndexData>(userDataFile('index.json'), { photos: {} });
  let processed = 0;
  for (const record of Object.values(index.photos)) {
    if (!record.path) continue;
    try {
      await fs.promises.stat(record.path);
      await syncScannedPhotoToLibrary(record, { seedEmbedded: true });
      processed++;
    } catch {
      /* skip */
    }
  }
  return processed;
}
