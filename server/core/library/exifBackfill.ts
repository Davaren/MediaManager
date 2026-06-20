import * as fs from 'fs';
import { readJson } from '../../../src/shared/jsonStore';
import { userDataFile } from '../paths';
import type { PhotoRecord } from '../../../src/shared/types';
import { getCatalogMeta, setCatalogMeta } from './libraryDb';
import { seedFromEmbeddedFile } from './importSeeder';

interface IndexData {
  photos: Record<string, PhotoRecord>;
}

/** One-time EXIF/IPTC backfill for photos already in index.json (post JSON migration). */
export async function backfillEmbeddedMetadataIfNeeded(): Promise<void> {
  if (getCatalogMeta('exif_backfill_done', 0) === 1) return;

  const index = readJson<IndexData>(userDataFile('index.json'), { photos: {} });
  for (const record of Object.values(index.photos)) {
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
  setCatalogMeta('exif_backfill_done', 1);
}
