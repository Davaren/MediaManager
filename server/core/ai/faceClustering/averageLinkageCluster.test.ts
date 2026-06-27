import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord } from '../../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../../src/shared/types';
import { l2Normalize } from '../personMatching';
import { averageLinkageCluster } from './averageLinkageCluster';
import { buildEmbeddingMatrix } from './similarityMatrix';
import { clusterFacesAverageLinkage } from './clusterAssembly';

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

describe('averageLinkageCluster', () => {
  it('groups similar embeddings regardless of input order', () => {
    const nearA = l2Normalize([0.98, 0.02, 0]);
    const nearB = l2Normalize([0.97, 0.03, 0]);
    const far = l2Normalize([0, 1, 0]);

    const clusterKey = (faces: FaceRecord[]) =>
      clusterFacesAverageLinkage(faces, 0.55)
        .map((c) => [...c.faceIds].sort().join(','))
        .sort()
        .join('|');

    const forward = clusterKey([
      makeFace('a', nearA),
      makeFace('b', nearB),
      makeFace('far', far),
    ]);
    const reversed = clusterKey([
      makeFace('far', far),
      makeFace('b', nearB),
      makeFace('a', nearA),
    ]);
    const shuffled = clusterKey([
      makeFace('b', nearB),
      makeFace('far', far),
      makeFace('a', nearA),
    ]);

    assert.equal(forward, reversed);
    assert.equal(forward, shuffled);
    assert.ok(forward.includes('a,b') || forward.includes('b,a'));
  });
});

describe('clusterFacesAverageLinkage', () => {
  it('merges similar unknown faces into one cluster', () => {
    const nearA = makeFace('a', [0.98, 0.02, 0]);
    const nearB = makeFace('b', [0.97, 0.03, 0]);
    const far = makeFace('far', [0, 1, 0]);

    const clusters = clusterFacesAverageLinkage([far, nearA, nearB], 0.55);
    const merged = clusters.find((c) => c.faceIds.length === 2);
    assert.ok(merged);
    assert.deepEqual([...merged!.faceIds].sort(), ['a', 'b']);
  });
});
