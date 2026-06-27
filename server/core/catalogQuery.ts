import type { PhotoSummary } from '../../../src/shared/types';
import { getLibraryDb } from './library/libraryDb';
import { enrichSummary } from './ai/queryFilter';
import { toSummary } from './photosQuery';
import { listEditedPhotoIds } from './edits';
import { photoRecordFromRow } from './library/photoRowCodec';
import type { PhotoIndex } from './store';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

const BATCH_SIZE = 400;

const PHOTO_GEO_SELECT_SQL = `
  SELECT p.id, p.location_id, p.path, p.name, p.ext, p.kind, p.size, p.mtime_ms, p.birthtime_ms,
    p.width, p.height, p.duration_ms, p.is_live_photo, p.live_photo_role, p.live_photo_companion_id,
    p.live_photo_content_id, p.capture_taken_ms, p.capture_source, p.capture_confidence,
    b.file_id, b.relative_path, b.domain, b.source, b.message_context, b.protection_class, b.wrapped_key_b64,
    g.country, g.locality, g.display_name
  FROM photos p
  LEFT JOIN photo_backup_refs b ON b.photo_id = p.id
  LEFT JOIN geo_places g ON g.id = p.place_id`;

export function enrichWindowSummariesBatch(
  ids: string[],
  index: PhotoIndex,
  metadataStore: MetadataStore,
): Map<string, PhotoSummary> {
  const edited = listEditedPhotoIds();
  index.setHasEditsFn((id) => edited.has(id));
  index.setGetMetadataFn((id) => metadataStore.getForSummary(id));

  const map = new Map<string, PhotoSummary>();
  if (ids.length === 0) return map;

  const metadataBatch =
    typeof (metadataStore as { getBatch?: (ids: string[]) => Map<string, unknown> }).getBatch ===
    'function'
      ? (metadataStore as { getBatch: (ids: string[]) => Map<string, import('../../src/shared/types').PhotoMetadata> }).getBatch(ids)
      : null;

  for (let i = 0; i < ids.length; i += BATCH_SIZE) {
    const chunk = ids.slice(i, i + BATCH_SIZE);
    const placeholders = chunk.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(`${PHOTO_GEO_SELECT_SQL} WHERE p.id IN (${placeholders})`)
      .all(...chunk) as Array<Record<string, unknown>>;

    for (const row of rows) {
      const backupRow =
        row.file_id != null
          ? {
              file_id: String(row.file_id),
              relative_path: String(row.relative_path),
              domain: String(row.domain),
              source: row.source != null ? String(row.source) : null,
              message_context: row.message_context != null ? String(row.message_context) : null,
              protection_class: row.protection_class != null ? Number(row.protection_class) : null,
              wrapped_key_b64: row.wrapped_key_b64 != null ? String(row.wrapped_key_b64) : null,
            }
          : null;
      const record = photoRecordFromRow(
        row as Parameters<typeof photoRecordFromRow>[0],
        backupRow,
      );
      const id = record.id;
      const metadata = metadataBatch?.get(id) ?? metadataStore.getForSummary(id);
      const summary = enrichSummary(
        toSummary(record, {
          hasEdits: edited.has(id),
          metadata,
        }),
      );
      const geo =
        row.country || row.locality || row.display_name
          ? {
              country: row.country ? String(row.country) : undefined,
              city: row.locality ? String(row.locality) : undefined,
              displayName: row.display_name ? String(row.display_name) : undefined,
            }
          : undefined;
      map.set(id, geo ? { ...summary, geo } : summary);
    }
  }

  return map;
}
