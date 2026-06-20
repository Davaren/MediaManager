import { isPlayableMedia } from '../shared/mediaKind';
import type { PhotoSummary } from '../shared/types';
import { photoMediaCacheVersion } from '../mediaUrls';
import { thumbLoader, type ThumbPriority } from './ThumbLoader';

/** Start thumbnail generation for video/audio before cells scroll into view. */
export function prefetchPhotoThumbs(
  photos: PhotoSummary[],
  priority: ThumbPriority = 'prefetch',
): void {
  for (const photo of photos) {
    if (!isPlayableMedia(photo)) continue;
    void thumbLoader
      .request(photo.id, priority, photoMediaCacheVersion(photo))
      .catch(() => undefined);
  }
}
