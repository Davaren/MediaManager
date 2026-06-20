import type { PhotoMetadata, PhotoRecord } from '../../../src/shared/types';
import { getLibraryDb } from './libraryDb';
import { resolveEffectiveDate, type DateProvenance } from './provenance';

/** Ensure a photos row exists before FK inserts (faces, analysis, etc.). */
export function ensurePhotoRow(
  photoId: string,
  locationId: string,
  record?: PhotoRecord,
  metadata?: PhotoMetadata | null,
): void {
  const effective = resolveEffectiveDate({
    photo: record ?? { mtimeMs: metadata?.dateTakenMs ?? Date.now() },
    metadata,
    currentProvenance: 'mtime' as DateProvenance,
  });

  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
        live_photo_content_id, effective_date_taken_ms, date_provenance)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         location_id = excluded.location_id,
         path = excluded.path,
         name = excluded.name,
         ext = excluded.ext,
         kind = excluded.kind,
         size = excluded.size,
         mtime_ms = excluded.mtime_ms,
         birthtime_ms = excluded.birthtime_ms,
         effective_date_taken_ms = excluded.effective_date_taken_ms,
         date_provenance = excluded.date_provenance`,
    )
    .run(
      photoId,
      locationId,
      record?.path ?? '',
      record?.name ?? '',
      record?.ext ?? '',
      record?.kind ?? 'photo',
      record?.size ?? 0,
      record?.mtimeMs ?? 0,
      record?.birthtimeMs ?? null,
      record?.width ?? null,
      record?.height ?? null,
      record?.durationMs ?? null,
      record?.isLivePhoto ? 1 : 0,
      record?.livePhotoRole ?? null,
      record?.livePhotoCompanionId ?? null,
      record?.livePhotoContentId ?? null,
      effective.ms,
      effective.provenance,
    );
}
