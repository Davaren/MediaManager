import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, FaceReviewItem } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { patchReviewItemsAfterAssignment } from './reviewQueueIncremental';

const MATCH_OPTIONS = { minScore: 0.45, minMargin: 0.1 };

function makeFace(id: string, embedding: number[], personId?: string): FaceRecord {
  return {
    id,
    photoId: `photo-${id}`,
    box: { x: 0.3, y: 0.3, w: 0.2, h: 0.2 },
    embedding,
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...(personId ? { personId } : {}),
  };
}

function makeReviewItem(id: string, faceIds: string[]): FaceReviewItem {
  return {
    id,
    kind: 'unassigned',
    faceIds,
    photoIds: faceIds.map((fid) => `photo-${fid}`),
    representativeFaceId: faceIds[0],
    sampleFaceIds: [faceIds[0]],
    topMatches: [],
  };
}

describe('deleteFacesBatch review patch', () => {
  it('removes a whole cluster when all faces are deleted', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0.95, 0.05, 0])],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2'])];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f1', 'f2']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
      { spawnSingletons: false },
    );

    assert.deepEqual(result.removedIds, ['cluster-a']);
    assert.equal(result.items.length, 0);
    assert.equal(result.partialStructuralChange, false);
  });

  it('does not spawn singletons for deleted faces', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0.95, 0.05, 0])],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2'])];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f1']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
      { spawnSingletons: false },
    );

    assert.equal(result.removedIds.length, 0);
    assert.equal(result.items.length, 1);
    assert.deepEqual(result.items[0].faceIds, ['f2']);
    assert.equal(result.partialStructuralChange, true);
  });
});
