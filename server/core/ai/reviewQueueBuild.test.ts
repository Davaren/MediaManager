import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, Person } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { l2Normalize } from './personMatching';
import { buildReviewQueueFacesAsync } from './reviewQueueBuild';

const MATCH_OPTIONS = { minScore: 0.45, minMargin: 0.1 };

function makeFace(
  id: string,
  embedding: number[],
  personId?: string,
): FaceRecord {
  return {
    id,
    photoId: `photo-${id}`,
    box: { x: 0.3, y: 0.3, w: 0.2, h: 0.2 },
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...(personId ? { personId } : {}),
  };
}

describe('buildReviewQueueFacesAsync', () => {
  it('scores suggestions from assigned faces, not only unassigned clustering input', async () => {
    const alice: Person = { id: 'alice', name: 'Alice', createdAt: 1 };
    const assigned = makeFace('a1', [1, 0, 0], 'alice');
    const unassigned = makeFace('u1', [0.98, 0.02, 0]);

    const items = await buildReviewQueueFacesAsync({
      locationIds: ['loc-1'],
      singletonFaces: [],
      assignedFaces: [assigned],
      confirmedPeople: [alice],
      embeddingVersion: CURRENT_EMBEDDING_VERSION,
      faceTier: 'essential',
      clusterThreshold: 0.5,
      matchOptions: MATCH_OPTIONS,
      indexedFaceIds: [unassigned.id],
      previewClusterFaces: [unassigned],
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.topMatches[0]?.personId, 'alice');
    assert.ok((items[0]?.topMatches[0]?.score ?? 0) > 0.9);
    assert.equal(items[0]?.kind, 'suggested_match');
  });

  it('returns no suggestions when assigned faces are omitted from profile input', async () => {
    const alice: Person = { id: 'alice', name: 'Alice', createdAt: 1 };
    const unassigned = makeFace('u1', [0.98, 0.02, 0]);

    const items = await buildReviewQueueFacesAsync({
      locationIds: ['loc-1'],
      singletonFaces: [],
      assignedFaces: [],
      confirmedPeople: [alice],
      embeddingVersion: CURRENT_EMBEDDING_VERSION,
      faceTier: 'essential',
      clusterThreshold: 0.5,
      matchOptions: MATCH_OPTIONS,
      indexedFaceIds: [unassigned.id],
      previewClusterFaces: [unassigned],
    });

    assert.equal(items.length, 1);
    assert.equal(items[0]?.topMatches.length, 0);
    assert.equal(items[0]?.kind, 'unassigned');
  });
});
