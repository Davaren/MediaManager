import { purgePhotoFileArtifacts } from './artifacts/purge';

/** Remove per-photo file caches without deleting the source file or catalog rows. */
export function purgePhotoArtifacts(photoId: string, locationId?: string): void {
  purgePhotoFileArtifacts(photoId, locationId);
}
