import type {
  ClusterProgress,
  FaceRecord,
  FaceReviewItem,
  Person,
} from '../../../src/shared/types';
import {
  buildFaceReviewItems,
  buildPersonProfiles,
  clusterUnknownFaces,
  enrichClusterForReview,
  type ClusterWithCentroid,
  type MatchOptions,
} from './personMatching';

export interface ReviewQueueFacesBuildInput {
  /** Unassigned faces to cluster for review. */
  allFaces: FaceRecord[];
  /** Assigned faces used to build person match profiles (must not be limited to unassigned). */
  assignedFaces: FaceRecord[];
  confirmedPeople: Person[];
  embeddingVersion: number;
  faceTier: string;
  clusterThreshold: number;
  matchOptions: MatchOptions;
  indexedFaceIds: string[];
}

export type ReviewQueueBatchCallback = (
  items: FaceReviewItem[],
  progress: ClusterProgress,
) => void | Promise<void>;

export type ReviewQueueWorkerMessage =
  | { type: 'batch'; items: FaceReviewItem[]; progress: ClusterProgress }
  | { type: 'done'; items: FaceReviewItem[] };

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

function createEnricher(
  input: ReviewQueueFacesBuildInput,
  profiles: ReturnType<typeof buildPersonProfiles>,
  indexedSet: Set<string>,
) {
  const pickSample = (faceIds: string[], preferredId?: string) =>
    pickIndexedFaceIds(indexedSet, faceIds, preferredId);

  return (changedClusters: ClusterWithCentroid[]): FaceReviewItem[] =>
    changedClusters.map((cluster) =>
      enrichClusterForReview(
        cluster,
        profiles,
        input.matchOptions,
        pickSample(cluster.faceIds, cluster.representativeFaceId),
      ),
    );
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
  const enrichClusters = createEnricher(input, profiles, indexedSet);
  const pickSample = (faceIds: string[], preferredId?: string) =>
    pickIndexedFaceIds(indexedSet, faceIds, preferredId);

  const clusters = await clusterUnknownFaces(input.allFaces, profiles, {
    clusterThreshold: input.clusterThreshold,
    ...input.matchOptions,
    onClusterBatch: onBatch
      ? async (changedClusters, progress) => {
          if (progress.phase === 'done') {
            await onBatch([], progress);
            return;
          }
          const items = enrichClusters(changedClusters);
          if (items.length > 0) {
            await onBatch(items, { ...progress, phase: 'matching' });
          }
        }
      : undefined,
  });

  return buildFaceReviewItems(clusters, profiles, input.matchOptions, pickSample);
}
