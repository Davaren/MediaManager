import { l2Normalize } from '../personMatching';

export interface EmbeddingMatrix {
  /** Row-major n × dim normalized embeddings. */
  data: Float32Array;
  count: number;
  dim: number;
}

export function buildEmbeddingMatrix(embeddings: number[][]): EmbeddingMatrix {
  const count = embeddings.length;
  if (count === 0) return { data: new Float32Array(0), count: 0, dim: 0 };
  const dim = embeddings[0]!.length;
  const data = new Float32Array(count * dim);
  for (let i = 0; i < count; i++) {
    const normalized = l2Normalize(embeddings[i]!);
    data.set(normalized, i * dim);
  }
  return { data, count, dim };
}

/** Upper-triangle-packed cosine similarity matrix (length n*(n-1)/2). */
export function computeSimilarityMatrix(matrix: EmbeddingMatrix): Float32Array {
  const { data, count, dim } = matrix;
  const size = (count * (count - 1)) / 2;
  const sim = new Float32Array(size);
  if (count === 0) return sim;

  let idx = 0;
  for (let i = 0; i < count; i++) {
    const rowI = i * dim;
    for (let j = i + 1; j < count; j++) {
      const rowJ = j * dim;
      let dot = 0;
      for (let d = 0; d < dim; d++) {
        dot += data[rowI + d]! * data[rowJ + d]!;
      }
      sim[idx++] = dot;
    }
  }
  return sim;
}

export function packedIndex(i: number, j: number, n: number): number {
  if (i > j) [i, j] = [j, i];
  return ((2 * n - i - 1) * i) / 2 + (j - i - 1);
}

export function getPackedSimilarity(
  sim: Float32Array,
  n: number,
  i: number,
  j: number,
): number {
  if (i === j) return 1;
  return sim[packedIndex(i, j, n)]!;
}

export function setPackedSimilarity(
  sim: Float32Array,
  n: number,
  i: number,
  j: number,
  value: number,
): void {
  sim[packedIndex(i, j, n)] = value;
}
