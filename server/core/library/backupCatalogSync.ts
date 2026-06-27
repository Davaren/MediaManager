import type { PhotoRecord } from '../../../src/shared/types';
import { getMetadataStore } from '../metadata';
import { yieldEventLoop } from '../asyncUtils';
import { seedFromEmbeddedFile } from './importSeeder';
import { getLibraryDb, scheduleLibraryFlush } from './libraryDb';
import {
  syncPhotoCatalogRow,
  type CatalogSyncCaptureHints,
  type CatalogSyncGpsHints,
} from './queryIndex';

export function upsertPhotoBackupRef(
  photoId: string,
  backupRef: NonNullable<PhotoRecord['backupRef']>,
): void {
  const messageContext = backupRef.messageContext
    ? JSON.stringify(backupRef.messageContext)
    : null;
  getLibraryDb()
    .prepare(
      `INSERT INTO photo_backup_refs (photo_id, file_id, relative_path, domain, source, message_context,
        protection_class, wrapped_key_b64)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(photo_id) DO UPDATE SET
         file_id = excluded.file_id,
         relative_path = excluded.relative_path,
         domain = excluded.domain,
         source = excluded.source,
         message_context = excluded.message_context,
         protection_class = excluded.protection_class,
         wrapped_key_b64 = excluded.wrapped_key_b64`,
    )
    .run(
      photoId,
      backupRef.fileID,
      backupRef.relativePath,
      backupRef.domain,
      backupRef.source ?? null,
      messageContext,
      backupRef.protectionClass ?? null,
      backupRef.wrappedKeyB64 ?? null,
    );
  scheduleLibraryFlush();
}

/** Sync a scanned/indexed photo into library.db with optional embedded metadata seeding. */
export async function syncScannedPhotoToLibrary(
  record: PhotoRecord,
  options: {
    seedEmbedded?: boolean;
    captureHints?: CatalogSyncCaptureHints;
    gpsHints?: CatalogSyncGpsHints;
  } = {},
): Promise<void> {
  const metadataStore = getMetadataStore();
  let embeddedCapture = options.captureHints?.embeddedCapture;
  let exifGps = options.gpsHints?.exifGps;
  if (options.seedEmbedded !== false && record.path) {
    try {
      const embedded = await seedFromEmbeddedFile({
        photoId: record.id,
        filePath: record.path,
        ext: record.ext,
        metadata: metadataStore.get(record.id),
      });
      if (embedded.embeddedCapture) embeddedCapture = embedded.embeddedCapture;
      if (embedded.gpsLatitude !== undefined && embedded.gpsLongitude !== undefined) {
        exifGps = { latitude: embedded.gpsLatitude, longitude: embedded.gpsLongitude };
      }
    } catch {
      /* unreadable embedded metadata */
    }
  }

  const messageDateMs =
    options.captureHints?.messageDateMs ?? record.backupRef?.messageContext?.dateMs;

  syncPhotoCatalogRow(record, metadataStore, {
    embeddedCapture,
    iosDateMs: options.captureHints?.iosDateMs,
    messageDateMs,
    userDateOverride: options.captureHints?.userDateOverride,
    exifGps,
    iosGps: options.gpsHints?.iosGps,
  });

  if (record.backupRef) upsertPhotoBackupRef(record.id, record.backupRef);
}

export interface PendingCatalogSync {
  record: PhotoRecord;
  options: {
    seedEmbedded?: boolean;
    captureHints?: CatalogSyncCaptureHints;
    gpsHints?: CatalogSyncGpsHints;
  };
}

const CATALOG_SYNC_BATCH_SIZE = 150;

/** Flush queued catalog rows after a folder scan with yields between batches. */
export async function flushScannedPhotosToLibrary(
  pending: PendingCatalogSync[],
): Promise<void> {
  for (let i = 0; i < pending.length; i += CATALOG_SYNC_BATCH_SIZE) {
    const batch = pending.slice(i, i + CATALOG_SYNC_BATCH_SIZE);
    for (const item of batch) {
      await syncScannedPhotoToLibrary(item.record, item.options);
    }
    await yieldEventLoop();
  }
}

export function syncPhotoCatalogWithIosDate(
  record: PhotoRecord,
  iosDateMs: number,
): void {
  const metadataStore = getMetadataStore();
  syncPhotoCatalogRow(record, metadataStore, { iosDateMs });
}

export function syncPhotoCatalogWithIosGps(
  record: PhotoRecord,
  latitude: number,
  longitude: number,
): void {
  const metadataStore = getMetadataStore();
  syncPhotoCatalogRow(record, metadataStore, {
    iosGps: { latitude, longitude },
  });
}

/** @deprecated Use captureHints */
export type CatalogSyncDateHints = CatalogSyncCaptureHints;
