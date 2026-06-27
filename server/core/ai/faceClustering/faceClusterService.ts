import type { FaceRecord } from '../../../../src/shared/types';
import { DEFAULT_CLUSTER_THRESHOLD } from '../../../../src/shared/types';
import { clusterFacesAverageLinkage, computeCohesionForCluster } from './clusterAssembly';
import {
  assignFacesToCluster,
  clearAllClusters,
  clearClustersForLocation,
  deleteCluster,
  deleteClusterIfEmpty,
  getClusterSummariesForLocation,
  getPhotoLocationId,
  insertClusterFromGroup,
  insertSingletonCluster,
  loadClusterMembers,
  loadClustersWithMembers,
  persistClustersForLocation,
  removeFaceFromCluster,
  updateClusterStats,
} from './faceClusterStore';
import {
  computeClusterQueryEmbedding,
  cosineSimilarity,
  type ClusterWithCentroid,
} from '../personMatching';
import { getFacesStore } from '../facesStore';
import type { ReviewFacesLoadOptions } from '../reviewFacesLoad';
import { isReviewClusterCandidate } from '../reviewFacesLoad';
import { runDeferredBatches } from '../../library/deferredBatch';
import { readJson } from '../../../../src/shared/jsonStore';
import { userDataFile } from '../../paths';
import type { Settings } from '../../../../src/shared/types';

export interface FaceClusterBuildOptions {
  clusterThreshold?: number;
  embeddingVersion: number;
}

function averageLinkageToCluster(face: FaceRecord, members: FaceRecord[]): number {
  if (members.length === 0 || face.embedding.length === 0) return -1;
  let sum = 0;
  let count = 0;
  for (const member of members) {
    if (member.embedding.length === 0) continue;
    sum += cosineSimilarity(face.embedding, member.embedding);
    count++;
  }
  return count > 0 ? sum / count : -1;
}

function refreshClusterStats(clusterId: string): void {
  const faces = loadClusterMembers(clusterId);
  if (faces.length === 0) {
    deleteClusterIfEmpty(clusterId);
    return;
  }
  const photoIds = [...new Set(faces.map((f) => f.photoId))];
  const base: ClusterWithCentroid = {
    clusterId,
    faceIds: faces.map((f) => f.id),
    photoIds,
    representativeFaceId: faces[0]!.id,
    centroid: [],
    faces,
  };
  const centroid = computeClusterQueryEmbedding(base);
  const repFace = faces.find((f) => f.embedding.length > 0) ?? faces[0]!;
  updateClusterStats(
    clusterId,
    repFace.id,
    faces.length,
    photoIds.length,
    computeCohesionForCluster({ ...base, centroid: [...centroid] }) ?? null,
  );
}

export function rebuildLocationClusters(
  locationId: string,
  options: FaceClusterBuildOptions,
): number {
  const threshold = options.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
  const facesStore = getFacesStore();
  const loadOptions: ReviewFacesLoadOptions = {
    embeddingVersion: options.embeddingVersion,
    skipClusterCandidates: false,
  };

  const candidates = facesStore.getReviewClusterCandidates([locationId], loadOptions);
  const singletons = facesStore.getReviewSingletonFaces([locationId], loadOptions);

  const clusters = clusterFacesAverageLinkage(candidates, threshold);
  for (const face of singletons) {
    clusters.push({
      clusterId: face.id,
      faceIds: [face.id],
      photoIds: [face.photoId],
      representativeFaceId: face.id,
      centroid: face.embedding.length > 0 ? [...face.embedding] : [],
      faces: [face],
    });
  }

  persistClustersForLocation(locationId, clusters, threshold, options.embeddingVersion);
  return candidates.length + singletons.length;
}

export async function rebuildAllLocations(options: FaceClusterBuildOptions): Promise<number> {
  const settings = readJson<Settings>(userDataFile('settings.json'), { locations: [] } as unknown as Settings);
  const locationIds = (settings.locations ?? []).map((l) => l.id);
  let total = 0;

  await runDeferredBatches(locationIds, 1, async (batch) => {
    for (const locationId of batch) {
      total += rebuildLocationClusters(locationId, options);
    }
  });

  return total;
}

export function loadClustersForReview(
  locationIds: string[],
  options: FaceClusterBuildOptions,
): ClusterWithCentroid[] {
  const facesStore = getFacesStore();
  const loadOptions: ReviewFacesLoadOptions = {
    embeddingVersion: options.embeddingVersion,
    skipClusterCandidates: false,
  };

  const persisted = loadClustersWithMembers(locationIds, options.embeddingVersion);
  const persistedFaceIds = new Set(persisted.flatMap((c) => c.faceIds));

  const singletons = facesStore
    .getReviewSingletonFaces(locationIds, loadOptions)
    .filter((f) => !persistedFaceIds.has(f.id));

  const orphanClusters: ClusterWithCentroid[] = singletons.map((face) => ({
    clusterId: face.id,
    faceIds: [face.id],
    photoIds: [face.photoId],
    representativeFaceId: face.id,
    centroid: face.embedding.length > 0 ? [...face.embedding] : [],
    faces: [face],
  }));

  return [...persisted, ...orphanClusters].sort((a, b) => b.faceIds.length - a.faceIds.length);
}

export function clusterFacesInMemory(
  faces: FaceRecord[],
  threshold: number,
): ClusterWithCentroid[] {
  return clusterFacesAverageLinkage(faces, threshold);
}

export function assignFaceToCluster(
  face: FaceRecord,
  locationId: string,
  options: FaceClusterBuildOptions,
): string {
  const threshold = options.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;
  if (!isReviewClusterCandidate(face, { embeddingVersion: options.embeddingVersion })) {
    return insertSingletonCluster(locationId, face, threshold, options.embeddingVersion);
  }

  const summaries = getClusterSummariesForLocation(locationId, options.embeddingVersion);
  let bestClusterId: string | null = null;
  let bestLinkage = -1;

  for (const summary of summaries) {
    const members = loadClusterMembers(summary.id);
    const rep = members.find((m) => m.id === summary.representativeFaceId) ?? members[0];
    if (!rep || rep.embedding.length === 0) continue;

    const medoidSim = cosineSimilarity(face.embedding, rep.embedding);
    if (medoidSim < threshold - 0.05) continue;

    const linkage = averageLinkageToCluster(face, members);
    if (linkage >= threshold && linkage > bestLinkage) {
      bestLinkage = linkage;
      bestClusterId = summary.id;
    }
  }

  if (bestClusterId) {
    assignFacesToCluster(bestClusterId, [face.id]);
    refreshClusterStats(bestClusterId);
    return bestClusterId;
  }

  return insertSingletonCluster(locationId, face, threshold, options.embeddingVersion);
}

export function assignFacesToClusters(
  faces: FaceRecord[],
  options: FaceClusterBuildOptions,
): void {
  for (const face of faces) {
    if (face.personId || face.reviewSkipped) {
      removeFaceFromCluster(face.id);
      continue;
    }
    const locationId = getPhotoLocationId(face.photoId);
    if (!locationId) continue;
    assignFaceToCluster(face, locationId, options);
  }
}

export function onPhotoFacesUpdated(
  photoId: string,
  createdFaces: FaceRecord[],
  removedFaceIds: string[],
  options: FaceClusterBuildOptions,
): void {
  for (const faceId of removedFaceIds) {
    const clusterId = removeFaceFromCluster(faceId);
    if (clusterId) refreshClusterStats(clusterId);
  }

  const locationId = getPhotoLocationId(photoId);
  if (!locationId) return;

  const newUnassigned = createdFaces.filter((f) => !f.personId && !f.reviewSkipped);
  assignFacesToClusters(newUnassigned, options);
}

export function onFacesAssignedOrSkipped(faceIds: string[]): void {
  for (const faceId of faceIds) {
    const clusterId = removeFaceFromCluster(faceId);
    if (clusterId) refreshClusterStats(clusterId);
  }
}

export function onFacesDeleted(faceIds: string[]): void {
  onFacesAssignedOrSkipped(faceIds);
}

export function excludeFaceFromCluster(
  faceId: string,
  options: FaceClusterBuildOptions,
): { removedClusterId: string | null; newClusterId: string | null } {
  const facesStore = getFacesStore();
  const face = facesStore.get(faceId);
  if (!face) return { removedClusterId: null, newClusterId: null };

  const clusterId = removeFaceFromCluster(faceId);
  let newClusterId: string | null = null;

  const locationId = getPhotoLocationId(face.photoId);
  const threshold = options.clusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD;

  if (locationId && !face.personId && !face.reviewSkipped) {
    newClusterId = insertSingletonCluster(locationId, face, threshold, options.embeddingVersion);
  }

  if (clusterId) {
    const remaining = loadClusterMembers(clusterId);
    if (remaining.length === 0) {
      deleteClusterIfEmpty(clusterId);
    } else if (remaining.length === 1) {
      refreshClusterStats(clusterId);
    } else {
      const locId = getPhotoLocationId(remaining[0]!.photoId);
      const subClusters = clusterFacesAverageLinkage(remaining, threshold);
      deleteCluster(clusterId);
      if (locId) {
        for (const sub of subClusters) {
          insertClusterFromGroup(locId, sub, threshold, options.embeddingVersion);
        }
      }
    }
  }

  return { removedClusterId: clusterId, newClusterId };
}

export function rebuildClustersForSettingsChange(
  locationIds: string[],
  options: FaceClusterBuildOptions,
): number {
  let total = 0;
  for (const locationId of locationIds) {
    clearClustersForLocation(locationId);
    total += rebuildLocationClusters(locationId, options);
  }
  return total;
}

export { clearAllClusters };
