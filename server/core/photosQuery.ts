import type { PhotoRecord, PhotoMetadata, PhotoSummary } from '../../src/shared/types';
import { mediaKind } from '../../src/shared/mediaKind';
export { queryPhotos } from '../../src/shared/photosQuery';
export type { PhotosQueryOptions, GroupBy, SortMode, KindFilter } from '../../src/shared/types';

export function toSummary(
  photo: PhotoRecord,
  options: { hasEdits?: boolean; editUpdatedAt?: number; metadata?: PhotoMetadata } = {},
): PhotoSummary {
  const summary: PhotoSummary = {
    id: photo.id,
    name: photo.name,
    ext: photo.ext,
    kind: photo.kind ?? mediaKind(photo.ext),
    size: photo.size,
    mtimeMs: photo.mtimeMs,
    birthtimeMs: photo.birthtimeMs,
    locationId: photo.locationId,
    durationMs: photo.durationMs,
    width: photo.width,
    height: photo.height,
  };
  if (options.hasEdits) summary.hasEdits = true;
  if (options.editUpdatedAt !== undefined) summary.editUpdatedAt = options.editUpdatedAt;
  if (options.metadata) summary.metadata = options.metadata;
  if (photo.backupRef) summary.fromBackup = true;
  if (photo.backupRef?.source) summary.backupSource = photo.backupRef.source;
  if (photo.isLivePhoto) summary.isLivePhoto = true;
  if (photo.livePhotoRole) summary.livePhotoRole = photo.livePhotoRole;
  if (photo.livePhotoCompanionId) summary.livePhotoCompanionId = photo.livePhotoCompanionId;
  if (photo.captureTakenMs != null && photo.captureTakenMs > 0) {
    summary.captureTakenMs = photo.captureTakenMs;
  } else if (photo.captureTakenMs === null) {
    summary.captureTakenMs = null;
  }
  if (photo.captureSource) summary.captureSource = photo.captureSource;
  if (photo.captureConfidence) summary.captureConfidence = photo.captureConfidence;
  return summary;
}
