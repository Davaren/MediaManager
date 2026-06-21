import type { FaceRecord } from '../../../src/shared/types';
import { isUsableReferenceFace } from './personMatching';

/** Mirrors MIN_REFERENCE_CONFIDENCE in personMatching.ts */
export const REVIEW_MIN_REFERENCE_CONFIDENCE = 0.6;
export const REVIEW_ESTIMATED_DECODE_MAX_PX = 1280;
export const REVIEW_MIN_FACE_PX = 40;

export interface ReviewFacesLoadOptions {
  embeddingVersion: number;
  /** When true, all eligible faces load as metadata-only singletons (cloud tier). */
  skipClusterCandidates?: boolean;
}

export function reviewFacesLoadOptions(
  embeddingVersion: number,
  faceTier: string,
): ReviewFacesLoadOptions {
  return {
    embeddingVersion,
    skipClusterCandidates: faceTier === 'cloud',
  };
}

export function isReviewClusterCandidate(
  face: FaceRecord,
  options: ReviewFacesLoadOptions,
): boolean {
  if (options.skipClusterCandidates) return false;
  return isUsableReferenceFace(face, options.embeddingVersion);
}
