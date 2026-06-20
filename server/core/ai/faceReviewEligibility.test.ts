import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isFaceEligibleForReview } from './faceReviewEligibility';
import type { FaceRecord } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';

function makeFace(overrides: Partial<FaceRecord> & Pick<FaceRecord, 'id'>): FaceRecord {
  return {
    photoId: 'photo-1',
    box: { x: 0.3, y: 0.3, w: 0.2, h: 0.2 },
    embedding: [1, 0, 0],
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...overrides,
  };
}

describe('isFaceEligibleForReview', () => {
  it('returns false for assigned faces', () => {
    const face = makeFace({ id: 'f1', personId: 'p1' });
    assert.equal(isFaceEligibleForReview(face, () => true), false);
  });

  it('returns false for review-skipped faces', () => {
    const face = makeFace({ id: 'f1', reviewSkipped: true });
    assert.equal(isFaceEligibleForReview(face, () => true), false);
  });

  it('returns false when photo is not indexed', () => {
    const face = makeFace({ id: 'f1' });
    assert.equal(isFaceEligibleForReview(face, () => false), false);
  });

  it('returns true for unassigned indexed faces', () => {
    const face = makeFace({ id: 'f1' });
    assert.equal(isFaceEligibleForReview(face, () => true), true);
  });
});
