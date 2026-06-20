import { thumbLoader } from './ThumbLoader';
import { evictMediaPrefetch } from './MediaPrefetch';

/** Drop cached full-size and thumb blobs after in-place file edits. */
export function evictPhotoMediaCaches(photoId: string): void {
  thumbLoader.evictPhoto(photoId);
  evictMediaPrefetch(photoId);
}
