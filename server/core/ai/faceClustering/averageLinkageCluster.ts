import {
  computeSimilarityMatrix,
  getPackedSimilarity,
  buildEmbeddingMatrix,
  type EmbeddingMatrix,
} from './similarityMatrix';

export interface ClusterGroup {
  /** Member indices into the original face array. */
  members: number[];
}

function averageLinkageBetween(
  sim: Float32Array,
  n: number,
  membersA: number[],
  membersB: number[],
): number {
  let sum = 0;
  let count = 0;
  for (const i of membersA) {
    for (const j of membersB) {
      sum += getPackedSimilarity(sim, n, i, j);
      count++;
    }
  }
  return count > 0 ? sum / count : -1;
}

function clusterSortKey(members: number[]): string {
  return [...members].sort((a, b) => a - b).join(',');
}

/**
 * Average-linkage agglomerative clustering on a precomputed similarity matrix.
 * Merges while best inter-cluster average similarity >= threshold.
 */
export function averageLinkageCluster(
  matrix: EmbeddingMatrix,
  threshold: number,
): ClusterGroup[] {
  const n = matrix.count;
  if (n === 0) return [];
  if (n === 1) return [{ members: [0] }];

  const sim = computeSimilarityMatrix(matrix);
  let clusters: number[][] = [];
  for (let i = 0; i < n; i++) {
    clusters.push([i]);
  }

  while (clusters.length > 1) {
    let bestSim = -1;
    let bestI = -1;
    let bestJ = -1;

    for (let i = 0; i < clusters.length; i++) {
      for (let j = i + 1; j < clusters.length; j++) {
        const linkage = averageLinkageBetween(sim, n, clusters[i]!, clusters[j]!);
        if (linkage > bestSim) {
          bestSim = linkage;
          bestI = i;
          bestJ = j;
        }
      }
    }

    if (bestSim < threshold || bestI < 0 || bestJ < 0) break;

    const merged = [...clusters[bestI]!, ...clusters[bestJ]!];
    clusters = clusters.filter((_, idx) => idx !== bestI && idx !== bestJ);
    clusters.push(merged);
  }

  return clusters.map((members) => ({ members: [...members].sort((a, b) => a - b) }));
}

function extractRow(matrix: EmbeddingMatrix, idx: number): number[] {
  const row = new Array(matrix.dim);
  const offset = idx * matrix.dim;
  for (let d = 0; d < matrix.dim; d++) row[d] = matrix.data[offset + d]!;
  return row;
}

/** Cluster faces in date-ordered blocks when count exceeds memory guard. */
export function averageLinkageClusterBlocked(
  matrix: EmbeddingMatrix,
  threshold: number,
  blockSize = 2000,
  overlap = 200,
): ClusterGroup[] {
  const n = matrix.count;
  if (n <= 6000) {
    return averageLinkageCluster(matrix, threshold);
  }

  const blockGroups: ClusterGroup[] = [];
  for (let start = 0; start < n; start += blockSize - overlap) {
    const end = Math.min(start + blockSize, n);
    const blockMembers: number[] = [];
    for (let i = start; i < end; i++) blockMembers.push(i);
    const subEmbeddings = blockMembers.map((idx) => extractRow(matrix, idx));
    const subMatrix = buildEmbeddingMatrix(subEmbeddings);
    const subClusters = averageLinkageCluster(subMatrix, threshold);
    for (const group of subClusters) {
      blockGroups.push({
        members: group.members.map((local) => blockMembers[local]!),
      });
    }
    if (end >= n) break;
  }

  if (blockGroups.length <= 1) return blockGroups;

  const medoidEmbeddings = blockGroups.map((group) => extractRow(matrix, group.members[0]!));
  const metaMatrix = buildEmbeddingMatrix(medoidEmbeddings);
  const metaClusters = averageLinkageCluster(metaMatrix, threshold);

  const merged: ClusterGroup[] = [];
  for (const meta of metaClusters) {
    const members: number[] = [];
    for (const localIdx of meta.members) {
      members.push(...blockGroups[localIdx]!.members);
    }
    merged.push({ members: [...new Set(members)].sort((a, b) => a - b) });
  }
  return merged;
}

export { clusterSortKey };
