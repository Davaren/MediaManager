import type { PhotoRecord } from '../../../src/shared/types';
import { getMetadataStore } from '../metadata';
import { seedFromEmbeddedFile } from './importSeeder';
import { getLibraryDb, scheduleLibraryFlush } from './libraryDb';
import { syncPhotoCatalogRow, type CatalogSyncDateHints } from './queryIndex';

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
    dateHints?: CatalogSyncDateHints;
  } = {},
): Promise<void> {
  const metadataStore = getMetadataStore();
  let exifDateMs = options.dateHints?.exifDateMs;
  if (options.seedEmbedded !== false && record.path) {
    try {
      const embedded = await seedFromEmbeddedFile({
        photoId: record.id,
        filePath: record.path,
        ext: record.ext,
        metadata: metadataStore.get(record.id),
      });
      if (embedded.exifDateMs !== undefined) exifDateMs = embedded.exifDateMs;
    } catch {
      /* unreadable embedded metadata */
    }
  }

  const messageDateMs =
    options.dateHints?.messageDateMs ?? record.backupRef?.messageContext?.dateMs;

  syncPhotoCatalogRow(record, metadataStore, {
    ...options.dateHints,
    exifDateMs,
    messageDateMs,
  });

  if (record.backupRef) upsertPhotoBackupRef(record.id, record.backupRef);
}

export function syncPhotoCatalogWithIosDate(
  record: PhotoRecord,
  iosDateMs: number,
): void {
  const metadataStore = getMetadataStore();
  syncPhotoCatalogRow(record, metadataStore, { iosDateMs });
}
