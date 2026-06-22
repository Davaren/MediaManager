import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import {
  clusterUnknownFacesAgglomerative,
  l2Normalize,
  sortFacesForClustering,
} from './personMatching';

const MATCH_BOX = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };

function makeFace(
  id: string,
  embedding: number[],
  photoId = `photo-${id}`,
): FaceRecord {
  return {
    id,
    photoId,
    box: MATCH_BOX,
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
  };
}

describe('clusterUnknownFacesAgglomerative', () => {
  it('groups similar embeddings regardless of input order', () => {
    const base = l2Normalize([1, 0, 0]);
    const nearA = l2Normalize([0.98, 0.02, 0]);
    const nearB = l2Normalize([0.97, 0.03, 0]);
    const far = l2Normalize([0, 1, 0]);

    const faces = [
      makeFace('far', far),
      makeFace('a', nearA),
      makeFace('b', nearB),
    ];
    const shuffled = [faces[2]!, faces[0]!, faces[1]!];

    const forward = clusterUnknownFacesAgglomerative(faces, 0.55);
    const reversed = clusterUnknownFacesAgglomerative([...faces].reverse(), 0.55);
    const mixed = clusterUnknownFacesAgglomerative(shuffled, 0.55);

    const clusterKey = (clusters: ReturnType<typeof clusterUnknownFacesAgglomerative>) =>
      clusters
        .map((c) => [...c.faceIds].sort().join(','))
        .sort()
        .join('|');

    assert.equal(clusterKey(forward), clusterKey(reversed));
    assert.equal(clusterKey(forward), clusterKey(mixed));
    assert.equal(forward.find((c) => c.faceIds.length === 2)?.faceIds.sort().join(','), 'a,b');
  });
});

describe('sortFacesForClustering', () => {
  it('orders by photo date then quality', () => {
    const lowQuality = makeFace('low', [1, 0, 0], 'old-photo');
    lowQuality.confidence = 0.5;
    lowQuality.box = { x: 0.3, y: 0.3, w: 0.05, h: 0.05 };

    const highQuality = makeFace('high', [1, 0, 0], 'new-photo');
    highQuality.confidence = 0.95;
    highQuality.box = { x: 0.3, y: 0.3, w: 0.3, h: 0.3 };

    const dates = new Map([
      ['old-photo', 1000],
      ['new-photo', 3000],
    ]);

    const sorted = sortFacesForClustering([lowQuality, highQuality], (id) => dates.get(id) ?? 0);
    assert.deepEqual(
      sorted.map((f) => f.id),
      ['high', 'low'],
    );
  });
});
