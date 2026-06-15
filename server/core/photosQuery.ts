import type { PhotoRecord, PhotoMetadata, PhotoSummary } from '../../src/shared/types';
import { mediaKind } from '../../src/shared/mediaKind';
export { queryPhotos } from '../../src/shared/photosQuery';
export type { PhotosQueryOptions, GroupBy, SortMode, KindFilter } from '../../src/shared/types';

export function toSummary(
  photo: PhotoRecord,
  options: { hasEdits?: boolean; metadata?: PhotoMetadata } = {},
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
  if (options.metadata) summary.metadata = options.metadata;
  if (photo.backupRef) summary.fromBackup = true;
  if (photo.backupRef?.source) summary.backupSource = photo.backupRef.source;
  return summary;
}
