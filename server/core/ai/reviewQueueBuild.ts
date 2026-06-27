import type {
  ClusterProgress,
  FaceRecord,
  FaceReviewItem,
  Person,
} from '../../../src/shared/types';
import {
  buildFaceReviewItems,
  buildPersonProfiles,
  enrichClusterForReview,
  type ClusterWithCentroid,
  type MatchOptions,
} from './personMatching';
import {
  clusterFacesInMemory,
  loadClustersForReview,
} from './faceClustering/faceClusterService';

export interface ReviewQueueFacesBuildInput {
  locationIds: string[];
  /** Unassigned singleton faces without persisted clusters (cloud tier / low quality). */
  singletonFaces: FaceRecord[];
  /** Assigned faces used to build person match profiles (must not be limited to unassigned). */
  assignedFaces: FaceRecord[];
  confirmedPeople: Person[];
  embeddingVersion: number;
  faceTier: string;
  clusterThreshold: number;
  matchOptions: MatchOptions;
  indexedFaceIds: string[];
  /** When set, run in-memory recluster for preview tuning instead of loading persisted clusters. */
  previewClusterFaces?: FaceRecord[];
}

export type ReviewQueueBatchCallback = (
  items: FaceReviewItem[],
  progress: ClusterProgress,
) => void | Promise<void>;

export function pickIndexedFaceIds(
  indexedFaceIds: Set<string>,
  faceIds: string[],
  preferredId?: string,
  limit = 6,
): string[] {
  const picked: string[] = [];
  const seen = new Set<string>();
  const tryAdd = (id?: string) => {
    if (!id || seen.has(id) || !indexedFaceIds.has(id)) return;
    seen.add(id);
    picked.push(id);
  };
  tryAdd(preferredId);
  for (const id of faceIds) {
    if (picked.length >= limit) break;
    tryAdd(id);
  }
  return picked;
}

export async function buildReviewQueueFacesAsync(
  input: ReviewQueueFacesBuildInput,
  onBatch?: ReviewQueueBatchCallback,
): Promise<FaceReviewItem[]> {
  const indexedSet = new Set(input.indexedFaceIds);
  const profiles =
    input.faceTier === 'cloud'
      ? []
      : buildPersonProfiles(
          input.assignedFaces,
          input.confirmedPeople,
          input.embeddingVersion,
        );
  const pickSample = (faceIds: string[], preferredId?: string) =>
    pickIndexedFaceIds(indexedSet, faceIds, preferredId);

  let clusters: ClusterWithCentroid[];
  if (input.previewClusterFaces) {
    clusters = clusterFacesInMemory(input.previewClusterFaces, input.clusterThreshold);
  } else {
    clusters = loadClustersForReview(input.locationIds, {
      clusterThreshold: input.clusterThreshold,
      embeddingVersion: input.embeddingVersion,
    });
  }

  const totalFaces = clusters.reduce((sum, c) => sum + c.faceIds.length, 0);
  if (onBatch) {
    await onBatch([], {
      phase: 'matching',
      done: 0,
      total: totalFaces,
      clustersReady: 0,
    });
  }

  const items = buildFaceReviewItems(clusters, profiles, input.matchOptions, pickSample);

  if (onBatch) {
    await onBatch(items, {
      phase: 'done',
      done: totalFaces,
      total: totalFaces,
      clustersReady: items.length,
    });
  }

  return items;
}

export { enrichClusterForReview };
