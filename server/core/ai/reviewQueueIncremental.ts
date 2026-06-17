import type {
  FaceRecord,
  FaceReviewItem,
  Person,
  TagReviewGroup,
  UnifiedReviewQueue,
} from '../../../src/shared/types';
import type { FacesStore } from './facesStore';
import {
  buildPersonProfiles,
  computeClusterQueryEmbedding,
  enrichClusterForReview,
  type ClusterWithCentroid,
  type MatchOptions,
  type PersonProfile,
} from './personMatching';

export function rebuildPersonProfile(
  personId: string,
  allFaces: FaceRecord[],
  people: Person[],
  embeddingVersion?: number,
): PersonProfile | null {
  const person = people.find((p) => p.id === personId);
  if (!person || person.isPlaceholder) return null;
  const profiles = buildPersonProfiles(
    allFaces.filter((f) => f.personId === personId),
    [person],
    embeddingVersion,
  );
  return profiles[0] ?? null;
}

export function updatePersonProfiles(
  profiles: PersonProfile[],
  affectedPersonIds: string[],
  allFaces: FaceRecord[],
  people: Person[],
  embeddingVersion?: number,
): PersonProfile[] {
  const next = [...profiles];
  for (const personId of affectedPersonIds) {
    const idx = next.findIndex((p) => p.personId === personId);
    const rebuilt = rebuildPersonProfile(personId, allFaces, people, embeddingVersion);
    if (rebuilt) {
      if (idx >= 0) next[idx] = rebuilt;
      else next.push(rebuilt);
    } else if (idx >= 0) {
      next.splice(idx, 1);
    }
  }
  return next;
}

export interface PatchReviewResult {
  items: FaceReviewItem[];
  removedIds: string[];
  partialStructuralChange: boolean;
}

export interface PatchReviewOptions {
  /** When true, removed unassigned faces become their own review items. */
  spawnSingletons?: boolean;
}

export function patchReviewItemsAfterAssignment(
  items: FaceReviewItem[],
  assignedFaceIds: Set<string>,
  getFace: (id: string) => FaceRecord | null | undefined,
  profiles: PersonProfile[],
  matchOptions: MatchOptions,
  pickSampleFaceIds: (faceIds: string[], preferredId?: string) => string[],
  options: PatchReviewOptions = {},
): PatchReviewResult {
  const removedIds: string[] = [];
  const nextItems: FaceReviewItem[] = [];
  let partialStructuralChange = false;
  const removedFromCluster = new Set<string>();

  for (const item of items) {
    const remainingFaceIds = item.faceIds.filter((id) => !assignedFaceIds.has(id));
    if (remainingFaceIds.length === 0) {
      removedIds.push(item.id);
      for (const id of item.faceIds) {
        if (assignedFaceIds.has(id)) removedFromCluster.add(id);
      }
      continue;
    }
    if (remainingFaceIds.length < item.faceIds.length) {
      partialStructuralChange = true;
      for (const id of item.faceIds) {
        if (assignedFaceIds.has(id)) removedFromCluster.add(id);
      }
    }

    const clusterFaces = remainingFaceIds
      .map((id) => getFace(id))
      .filter((f): f is FaceRecord => !!f && !f.personId);

    if (clusterFaces.length === 0) {
      removedIds.push(item.id);
      continue;
    }

    const photoIds = [...new Set(clusterFaces.map((f) => f.photoId))];
    const representativeFaceId =
      item.representativeFaceId && remainingFaceIds.includes(item.representativeFaceId)
        ? item.representativeFaceId
        : remainingFaceIds[0];

    const cluster: ClusterWithCentroid = {
      clusterId: item.id,
      faceIds: remainingFaceIds,
      photoIds,
      representativeFaceId,
      centroid: [],
      faces: clusterFaces,
    };
    cluster.centroid = computeClusterQueryEmbedding(cluster);

    const sampleFaceIds = pickSampleFaceIds(remainingFaceIds, representativeFaceId);
    nextItems.push(enrichClusterForReview(cluster, profiles, matchOptions, sampleFaceIds));
  }

  if (options.spawnSingletons) {
    for (const faceId of removedFromCluster) {
      const face = getFace(faceId);
      if (!face || face.personId) continue;
      if (nextItems.some((item) => item.faceIds.includes(faceId))) continue;

      const cluster: ClusterWithCentroid = {
        clusterId: faceId,
        faceIds: [faceId],
        photoIds: [face.photoId],
        representativeFaceId: faceId,
        centroid: face.embedding.length > 0 ? [...face.embedding] : [],
        faces: [face],
      };
      cluster.centroid = computeClusterQueryEmbedding(cluster);
      const sampleFaceIds = pickSampleFaceIds([faceId], faceId);
      nextItems.push(enrichClusterForReview(cluster, profiles, matchOptions, sampleFaceIds));
      partialStructuralChange = true;
    }
  }

  return {
    items: nextItems.sort((a, b) => b.faceIds.length - a.faceIds.length),
    removedIds,
    partialStructuralChange,
  };
}

export function patchReviewItemsAfterAssignmentFromStore(
  items: FaceReviewItem[],
  assignedFaceIds: string[],
  facesStore: FacesStore,
  profiles: PersonProfile[],
  matchOptions: MatchOptions,
  pickSampleFaceIds: (faceIds: string[], preferredId?: string) => string[],
): PatchReviewResult {
  return patchReviewItemsAfterAssignment(
    items,
    new Set(assignedFaceIds),
    (id) => facesStore.get(id),
    profiles,
    matchOptions,
    pickSampleFaceIds,
  );
}

export function recomputeReviewStats(
  allFaces: FaceRecord[],
  items: FaceReviewItem[],
  tags: TagReviewGroup[],
  placeholderCount: number,
  isFaceIndexed: (faceId: string) => boolean = () => true,
): UnifiedReviewQueue['stats'] {
  return {
    unassignedFaces: allFaces.filter((f) => !f.personId && isFaceIndexed(f.id)).length,
    suggestedMatches: items.filter((i) => i.kind === 'suggested_match').length,
    pendingTags: tags.reduce((sum, g) => sum + g.photoCount, 0),
    placeholderCount,
  };
}
