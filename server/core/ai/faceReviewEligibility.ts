import type { FaceRecord } from '../../../src/shared/types';

export function isFaceEligibleForReview(
  face: FaceRecord,
  isIndexed: (id: string) => boolean,
): boolean {
  return !face.personId && !face.reviewSkipped && isIndexed(face.id);
}
