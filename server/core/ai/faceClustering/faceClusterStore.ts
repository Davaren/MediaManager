import type { FaceRecord } from '../../../../src/shared/types';
import { getLibraryDb, scheduleLibraryFlush } from '../../library/libraryDb';
import { blobToEmbedding } from '../../library/embeddingCodec';
import { computeClusterQueryEmbedding, type ClusterWithCentroid } from '../personMatching';
import { computeCohesionForCluster } from './clusterAssembly';

export interface FaceReviewClusterRow {
  id: string;
  locationId: string;
  representativeFaceId: string;
  faceCount: number;
  photoCount: number;
  cohesion: number | null;
  buildThreshold: number;
  embeddingVersion: number;
  updatedAt: number;
}

function rowToCluster(row: Record<string, unknown>): FaceReviewClusterRow {
  return {
    id: String(row.id),
    locationId: String(row.location_id),
    representativeFaceId: String(row.representative_face_id),
    faceCount: Number(row.face_count),
    photoCount: Number(row.photo_count),
    cohesion: row.cohesion != null ? Number(row.cohesion) : null,
    buildThreshold: Number(row.build_threshold),
    embeddingVersion: Number(row.embedding_version),
    updatedAt: Number(row.updated_at),
  };
}

export function clearClustersForLocation(locationId: string): void {
  getLibraryDb()
    .prepare(
      `UPDATE faces SET review_cluster_id = NULL
       WHERE review_cluster_id IN (
         SELECT id FROM face_review_clusters WHERE location_id = ?
       )`,
    )
    .run(locationId);
  getLibraryDb()
    .prepare('DELETE FROM face_review_clusters WHERE location_id = ?')
    .run(locationId);
  scheduleLibraryFlush();
}

export function persistClustersForLocation(
  locationId: string,
  clusters: ClusterWithCentroid[],
  buildThreshold: number,
  embeddingVersion: number,
): void {
  const db = getLibraryDb();
  const now = Date.now();

  db.transaction(() => {
    db.prepare(
      `UPDATE faces SET review_cluster_id = NULL
       WHERE review_cluster_id IN (
         SELECT id FROM face_review_clusters WHERE location_id = ?
       )`,
    ).run(locationId);
    db.prepare('DELETE FROM face_review_clusters WHERE location_id = ?').run(locationId);

    const insertCluster = db.prepare(
      `INSERT INTO face_review_clusters
         (id, location_id, representative_face_id, face_count, photo_count, cohesion,
          build_threshold, embedding_version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const assignFace = db.prepare('UPDATE faces SET review_cluster_id = ? WHERE id = ?');

    for (const cluster of clusters) {
      const clusterId = cluster.clusterId;
      const cohesion = computeCohesionForCluster(cluster) ?? null;
      insertCluster.run(
        clusterId,
        locationId,
        cluster.representativeFaceId,
        cluster.faceIds.length,
        cluster.photoIds.length,
        cohesion,
        buildThreshold,
        embeddingVersion,
        now,
      );
      for (const faceId of cluster.faceIds) {
        assignFace.run(clusterId, faceId);
      }
    }
  });
  scheduleLibraryFlush();
}

export function insertSingletonCluster(
  locationId: string,
  face: FaceRecord,
  buildThreshold: number,
  embeddingVersion: number,
): string {
  const clusterId = face.id;
  const now = Date.now();
  getLibraryDb()
    .prepare(
      `INSERT INTO face_review_clusters
         (id, location_id, representative_face_id, face_count, photo_count, cohesion,
          build_threshold, embedding_version, updated_at)
       VALUES (?, ?, ?, 1, 1, NULL, ?, ?, ?)`,
    )
    .run(clusterId, locationId, face.id, buildThreshold, embeddingVersion, now);
  getLibraryDb()
    .prepare('UPDATE faces SET review_cluster_id = ? WHERE id = ?')
    .run(clusterId, face.id);
  scheduleLibraryFlush();
  return clusterId;
}

export function updateClusterStats(
  clusterId: string,
  representativeFaceId: string,
  faceCount: number,
  photoCount: number,
  cohesion: number | null,
): void {
  getLibraryDb()
    .prepare(
      `UPDATE face_review_clusters
       SET representative_face_id = ?, face_count = ?, photo_count = ?, cohesion = ?, updated_at = ?
       WHERE id = ?`,
    )
    .run(representativeFaceId, faceCount, photoCount, cohesion, Date.now(), clusterId);
  scheduleLibraryFlush();
}

export function deleteClusterIfEmpty(clusterId: string): boolean {
  const row = getLibraryDb()
    .prepare('SELECT COUNT(*) AS c FROM faces WHERE review_cluster_id = ?')
    .get(clusterId) as { c: number };
  if (Number(row.c) > 0) return false;
  getLibraryDb().prepare('DELETE FROM face_review_clusters WHERE id = ?').run(clusterId);
  scheduleLibraryFlush();
  return true;
}

export function removeFaceFromCluster(faceId: string): string | null {
  const row = getLibraryDb()
    .prepare('SELECT review_cluster_id FROM faces WHERE id = ?')
    .get(faceId) as { review_cluster_id: string | null } | undefined;
  const clusterId = row?.review_cluster_id ?? null;
  getLibraryDb()
    .prepare('UPDATE faces SET review_cluster_id = NULL WHERE id = ?')
    .run(faceId);
  if (clusterId) {
    deleteClusterIfEmpty(clusterId);
  }
  scheduleLibraryFlush();
  return clusterId;
}

export function loadClusterRowsForLocations(
  locationIds: string[],
  embeddingVersion: number,
): FaceReviewClusterRow[] {
  if (locationIds.length === 0) return [];
  const placeholders = locationIds.map(() => '?').join(', ');
  const rows = getLibraryDb()
    .prepare(
      `SELECT * FROM face_review_clusters
       WHERE location_id IN (${placeholders}) AND embedding_version = ?
       ORDER BY face_count DESC`,
    )
    .all(...locationIds, embeddingVersion) as Array<Record<string, unknown>>;
  return rows.map(rowToCluster);
}

export function loadClusterMembers(clusterId: string): FaceRecord[] {
  const rows = getLibraryDb()
    .prepare(
      `SELECT f.id, f.photo_id, f.person_id, f.review_cluster_id, f.box_x, f.box_y, f.box_w, f.box_h,
              f.embedding, f.confidence, f.embedding_version, f.review_skipped,
              f.external_face_id, f.external_provider
       FROM faces f WHERE f.review_cluster_id = ?`,
    )
    .all(clusterId) as Array<Record<string, unknown>>;

  return rows.map((row) => {
    const face: FaceRecord = {
      id: String(row.id),
      photoId: String(row.photo_id),
      box: {
        x: Number(row.box_x),
        y: Number(row.box_y),
        w: Number(row.box_w),
        h: Number(row.box_h),
      },
      embedding: blobToEmbedding(row.embedding as Buffer | undefined),
      confidence: Number(row.confidence),
      embeddingVersion: row.embedding_version != null ? Number(row.embedding_version) : undefined,
      reviewClusterId: String(row.review_cluster_id),
    };
    if (row.person_id) face.personId = String(row.person_id);
    if (row.review_skipped) face.reviewSkipped = true;
    if (row.external_face_id) face.externalFaceId = String(row.external_face_id);
    if (row.external_provider) {
      face.externalProvider = String(row.external_provider) as FaceRecord['externalProvider'];
    }
    return face;
  });
}

export function loadClustersWithMembers(
  locationIds: string[],
  embeddingVersion: number,
): ClusterWithCentroid[] {
  const clusterRows = loadClusterRowsForLocations(locationIds, embeddingVersion);

  return clusterRows.map((row) => {
    const faces = loadClusterMembers(row.id);
    const faceIds = faces.map((f) => f.id);
    const photoIds = [...new Set(faces.map((f) => f.photoId))];
    const base: ClusterWithCentroid = {
      clusterId: row.id,
      faceIds,
      photoIds,
      representativeFaceId: row.representativeFaceId,
      centroid: [],
      faces,
    };
    return { ...base, centroid: [...computeClusterQueryEmbedding(base)] };
  });
}

export function getClusterSummariesForLocation(
  locationId: string,
  embeddingVersion: number,
): FaceReviewClusterRow[] {
  return loadClusterRowsForLocations([locationId], embeddingVersion);
}

export function insertClusterFromGroup(
  locationId: string,
  cluster: ClusterWithCentroid,
  buildThreshold: number,
  embeddingVersion: number,
): void {
  const now = Date.now();
  const cohesion = computeCohesionForCluster(cluster) ?? null;
  getLibraryDb()
    .prepare(
      `INSERT OR REPLACE INTO face_review_clusters
         (id, location_id, representative_face_id, face_count, photo_count, cohesion,
          build_threshold, embedding_version, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      cluster.clusterId,
      locationId,
      cluster.representativeFaceId,
      cluster.faceIds.length,
      cluster.photoIds.length,
      cohesion,
      buildThreshold,
      embeddingVersion,
      now,
    );
  assignFacesToCluster(cluster.clusterId, cluster.faceIds);
}

export function deleteCluster(clusterId: string): void {
  getLibraryDb()
    .prepare('UPDATE faces SET review_cluster_id = NULL WHERE review_cluster_id = ?')
    .run(clusterId);
  getLibraryDb().prepare('DELETE FROM face_review_clusters WHERE id = ?').run(clusterId);
  scheduleLibraryFlush();
}

export function assignFacesToCluster(clusterId: string, faceIds: string[]): void {
  if (faceIds.length === 0) return;
  const db = getLibraryDb();
  const assign = db.prepare('UPDATE faces SET review_cluster_id = ? WHERE id = ?');
  db.transaction(() => {
    for (const faceId of faceIds) {
      assign.run(clusterId, faceId);
    }
  });
  scheduleLibraryFlush();
}

export function getPhotoLocationId(photoId: string): string | null {
  const row = getLibraryDb()
    .prepare('SELECT location_id FROM photos WHERE id = ?')
    .get(photoId) as { location_id: string } | undefined;
  return row ? String(row.location_id) : null;
}

export function clearAllClusters(): void {
  getLibraryDb().prepare('UPDATE faces SET review_cluster_id = NULL').run();
  getLibraryDb().prepare('DELETE FROM face_review_clusters').run();
  scheduleLibraryFlush();
}
