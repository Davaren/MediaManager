import * as fs from 'fs';
import * as path from 'path';
import type { PhotoIndex } from '../store';
import type { PhotoRecord } from '../../../src/shared/types';
import { mediaKind } from '../../../src/shared/mediaKind';
import { getMetadataStore } from '../metadata';
import { useSqliteCatalog } from '../library/storePlan';
import { syncScannedPhotoToLibrary } from '../library/backupCatalogSync';

export interface BackupMediaUpsertInput {
  id: string;
  blobPath: string;
  locationId: string;
  name: string;
  ext: string;
  size: number;
  mtimeMs: number;
  birthtimeMs?: number;
  backupRef: PhotoRecord['backupRef'];
  backupSource?: PhotoRecord['backupSource'];
}

export function indexBackupMediaEntry(index: PhotoIndex, input: BackupMediaUpsertInput): boolean {
  const existing = index.get(input.id);
  if (existing && existing.size === input.size && existing.mtimeMs === input.mtimeMs) {
    getMetadataStore().ensureDefaultDateTaken(input.id, { mtimeMs: input.mtimeMs });
    return false;
  }

  if (existing) index.hashStore.clearHashesForPhoto(input.id);

  const useCatalog = useSqliteCatalog();
  index.upsert(
    {
      id: input.id,
      path: input.blobPath,
      locationId: input.locationId,
      name: input.name,
      ext: input.ext,
      kind: mediaKind(input.ext),
      size: input.size,
      mtimeMs: input.mtimeMs,
      birthtimeMs: input.birthtimeMs,
      backupRef: input.backupRef,
      ...(input.backupSource ? { backupSource: input.backupSource } : {}),
    },
    false,
    undefined,
    { skipCatalogSync: useCatalog, deferHashMetaSync: true },
  );

  getMetadataStore().ensureDefaultDateTaken(input.id, { mtimeMs: input.mtimeMs });

  if (useCatalog) {
    const record = index.get(input.id);
    if (record) {
      void syncScannedPhotoToLibrary(record, {
        captureHints: { messageDateMs: input.backupRef?.messageContext?.dateMs },
      });
    }
  }

  return true;
}

export function statBackupBlob(blobPath: string): fs.Stats | null {
  try {
    return fs.statSync(blobPath);
  } catch {
    return null;
  }
}

export function extFromRelativePath(relativePath: string): string {
  return path.extname(relativePath).toLowerCase();
}
