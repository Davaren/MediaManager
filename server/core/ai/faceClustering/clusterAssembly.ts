import type { FaceRecord } from '../../../../src/shared/types';
import {
  computeClusterQueryEmbedding,
  cosineSimilarity,
  isUsableReferenceFace,
  type ClusterWithCentroid,
} from '../personMatching';
import {
  averageLinkageCluster,
  averageLinkageClusterBlocked,
  type ClusterGroup,
} from './averageLinkageCluster';
import { buildEmbeddingMatrix } from './similarityMatrix';

function computeClusterCohesionFromFaces(
  faces: FaceRecord[],
  centroid: number[],
): number | undefined {
  if (faces.length < 2 || centroid.length === 0) return undefined;
  let sum = 0;
  let count = 0;
  for (const face of faces) {
    if (!isUsableReferenceFace(face) || face.embedding.length === 0) continue;
    sum += cosineSimilarity(face.embedding, centroid);
    count++;
  }
  return count > 0 ? sum / count : undefined;
}

export function assembleClustersFromGroups(
  faces: FaceRecord[],
  groups: ClusterGroup[],
): ClusterWithCentroid[] {
  const clusters: ClusterWithCentroid[] = [];

  for (const group of groups) {
    const clusterFaces = group.members.map((idx) => faces[idx]!).filter(Boolean);
    if (clusterFaces.length === 0) continue;

    const faceIds = clusterFaces.map((f) => f.id);
    const photoIds = [...new Set(clusterFaces.map((f) => f.photoId))];
    const representativeFaceId = clusterFaces[0]!.id;

    const base: ClusterWithCentroid = {
      clusterId: representativeFaceId,
      faceIds,
      photoIds,
      representativeFaceId,
      centroid: [],
      faces: clusterFaces,
    };
    const centroid = computeClusterQueryEmbedding(base);
    clusters.push({
      ...base,
      centroid: [...centroid],
    });
  }

  return clusters.sort((a, b) => b.faceIds.length - a.faceIds.length);
}

export function computeCohesionForCluster(cluster: ClusterWithCentroid): number | undefined {
  const centroid =
    cluster.centroid.length > 0 ? cluster.centroid : computeClusterQueryEmbedding(cluster);
  return computeClusterCohesionFromFaces(cluster.faces, centroid);
}

export function clusterFacesAverageLinkage(
  faces: FaceRecord[],
  threshold: number,
): ClusterWithCentroid[] {
  const usable: FaceRecord[] = [];
  const lowQuality: FaceRecord[] = [];

  for (const face of faces) {
    if (isUsableReferenceFace(face) && face.embedding.length > 0) {
      usable.push(face);
    } else {
      lowQuality.push(face);
    }
  }

  const singletonClusters = lowQuality.map(
    (face): ClusterWithCentroid => ({
      clusterId: face.id,
      faceIds: [face.id],
      photoIds: [face.photoId],
      representativeFaceId: face.id,
      centroid: face.embedding.length > 0 ? [...face.embedding] : [],
      faces: [face],
    }),
  );

  if (usable.length === 0) return singletonClusters;

  const matrix = buildEmbeddingMatrix(usable.map((f) => f.embedding));
  const groups =
    usable.length > 6000
      ? averageLinkageClusterBlocked(matrix, threshold)
      : averageLinkageCluster(matrix, threshold);

  return [...assembleClustersFromGroups(usable, groups), ...singletonClusters].sort(
    (a, b) => b.faceIds.length - a.faceIds.length,
  );
}
