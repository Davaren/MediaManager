import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { l2Normalize } from '../personMatching';
import {
  buildEmbeddingMatrix,
  computeSimilarityMatrix,
  getPackedSimilarity,
  packedIndex,
} from './similarityMatrix';

describe('similarityMatrix', () => {
  it('computes cosine similarity for normalized embeddings', () => {
    const a = l2Normalize([1, 0, 0]);
    const b = l2Normalize([0, 1, 0]);
    const c = l2Normalize([1, 0, 0]);

    const matrix = buildEmbeddingMatrix([a, b, c]);
    const sim = computeSimilarityMatrix(matrix);

    assert.ok(Math.abs(getPackedSimilarity(sim, 3, 0, 2) - 1) < 1e-5);
    assert.ok(Math.abs(getPackedSimilarity(sim, 3, 0, 1)) < 1e-5);
    assert.equal(packedIndex(2, 0, 3), packedIndex(0, 2, 3));
  });
});
