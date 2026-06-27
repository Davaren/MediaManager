import type { FaceReviewItem } from '../../../shared/types';
import { faceCropLoader } from '../../../media/faceCropLoader';
import { thumbLoader, type ThumbPriority } from '../../../media/ThumbLoader';

const PHOTO_LIMIT = 6;

export function sampleFaceIdsForReviewItem(item: FaceReviewItem): string[] {
  return item.sampleFaceIds.length > 0 ? item.sampleFaceIds : item.faceIds.slice(0, 6);
}

export function prefetchReviewItemImages(
  item: FaceReviewItem,
  priority: ThumbPriority = 'prefetch',
): void {
  for (const faceId of sampleFaceIdsForReviewItem(item)) {
    void faceCropLoader.request(faceId, priority).catch(() => undefined);
  }
  for (const photoId of item.photoIds.slice(0, PHOTO_LIMIT)) {
    void thumbLoader.request(photoId, priority).catch(() => undefined);
  }
}
