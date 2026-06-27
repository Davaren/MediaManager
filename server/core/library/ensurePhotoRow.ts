import type { PhotoMetadata, PhotoRecord } from '../../../src/shared/types';
import { resolveCaptureTaken } from '../capture/resolve';
import { getLibraryDb } from './libraryDb';

/** Ensure a photos row exists before FK inserts (faces, analysis, etc.). */
export function ensurePhotoRow(
  photoId: string,
  locationId: string,
  record?: PhotoRecord,
  metadata?: PhotoMetadata | null,
): void {
  const capture = resolveCaptureTaken({
    photo: record ?? { mtimeMs: metadata?.dateTakenMs ?? Date.now() },
    userDateMs: metadata?.dateTakenMs,
    userDateOverride: metadata?.dateTakenMs !== undefined,
  });

  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, birthtime_ms,
        width, height, duration_ms, is_live_photo, live_photo_role, live_photo_companion_id,
        live_photo_content_id, capture_taken_ms, capture_source, capture_confidence)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         location_id = excluded.location_id,
         path = excluded.path,
         name = excluded.name,
         ext = excluded.ext,
         kind = excluded.kind,
         size = excluded.size,
         mtime_ms = excluded.mtime_ms,
         birthtime_ms = excluded.birthtime_ms,
         capture_taken_ms = excluded.capture_taken_ms,
         capture_source = excluded.capture_source,
         capture_confidence = excluded.capture_confidence`,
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
      capture.ms,
      capture.source,
      capture.confidence,
    );
}
