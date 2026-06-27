import * as crypto from 'crypto';
import type { FaceRecord } from '../../../src/shared/types';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
} from '../../../src/shared/types';
import type { ReviewFacesLoadOptions } from '../ai/reviewFacesLoad';
import {
  REVIEW_ESTIMATED_DECODE_MAX_PX,
  REVIEW_MIN_FACE_PX,
  REVIEW_MIN_REFERENCE_CONFIDENCE,
} from '../ai/reviewFacesLoad';
import { rebuildAiSummaryForPhoto } from '../ai/aiSummaryCompute';
import { deleteFaceCropForPhoto } from '../ai/faceCrop';
import { isValidFaceBox } from '../ai/faceBox';
import { faceBoxIoU, hasOverlappingFaceBoxes } from '../ai/faceOverlap';
import { blobToEmbedding, embeddingToBlob } from './embeddingCodec';
import { ensurePhotoRow } from './ensurePhotoRow';
import { getLibraryDb, scheduleLibraryFlush, flushLibraryDb } from './libraryDb';
import { rebuildPhotoSearch } from './queryIndex';

const STABLE_FACE_IOU = 0.5;

const REVIEW_FACE_SELECT_WITH_EMBEDDING = `f.id, f.photo_id, f.person_id, f.review_cluster_id, f.box_x, f.box_y, f.box_w, f.box_h,
  f.embedding, f.confidence, f.embedding_version, f.review_skipped,
  f.external_face_id, f.external_provider`;

const REVIEW_FACE_SELECT_NO_EMBEDDING = `f.id, f.photo_id, f.person_id, f.review_cluster_id, f.box_x, f.box_y, f.box_w, f.box_h,
  f.confidence, f.embedding_version, f.review_skipped,
  f.external_face_id, f.external_provider`;

function reviewBaseWhere(locationPlaceholders: string): string {
  return `f.person_id IS NULL AND f.review_skipped = 0 AND p.location_id IN (${locationPlaceholders})`;
}

function reviewClusterCandidateWhere(): string {
  return `COALESCE(f.embedding_version, ${AURAFACE_EMBEDDING_VERSION}) = ?
    AND COALESCE(f.embedding_version, ${AURAFACE_EMBEDDING_VERSION}) != ${CLOUD_FACE_EMBEDDING_VERSION}
    AND f.confidence >= ?
    AND MIN(f.box_w, f.box_h) * ${REVIEW_ESTIMATED_DECODE_MAX_PX} >= ${REVIEW_MIN_FACE_PX}
    AND f.embedding IS NOT NULL AND length(f.embedding) > 0`;
}

function reviewClusterCandidateParams(options: ReviewFacesLoadOptions): [number, number] {
  return [options.embeddingVersion, REVIEW_MIN_REFERENCE_CONFIDENCE];
}

function rowToFace(row: Record<string, unknown>): FaceRecord {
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
  };
  if (row.person_id) face.personId = String(row.person_id);
  if (row.review_cluster_id) face.reviewClusterId = String(row.review_cluster_id);
  if (row.review_skipped) face.reviewSkipped = true;
  if (row.external_face_id) face.externalFaceId = String(row.external_face_id);
  if (row.external_provider) face.externalProvider = String(row.external_provider) as FaceRecord['externalProvider'];
  return face;
}

function upsertFaceRecord(face: FaceRecord): void {
  ensurePhotoRow(face.photoId, 'unknown');
  getLibraryDb()
    .prepare(
      `INSERT INTO faces (id, photo_id, person_id, review_cluster_id, box_x, box_y, box_w, box_h, embedding, confidence,
        embedding_version, review_skipped, external_face_id, external_provider)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         photo_id = excluded.photo_id,
         person_id = excluded.person_id,
         review_cluster_id = excluded.review_cluster_id,
         box_x = excluded.box_x,
         box_y = excluded.box_y,
         box_w = excluded.box_w,
         box_h = excluded.box_h,
         embedding = excluded.embedding,
         confidence = excluded.confidence,
         embedding_version = excluded.embedding_version,
         review_skipped = excluded.review_skipped,
         external_face_id = excluded.external_face_id,
         external_provider = excluded.external_provider`,
    )
    .run(
      face.id,
      face.photoId,
      face.personId ?? null,
      face.reviewClusterId ?? null,
      face.box.x,
      face.box.y,
      face.box.w,
      face.box.h,
      face.embedding?.length ? embeddingToBlob(face.embedding) : null,
      face.confidence,
      face.embeddingVersion ?? null,
      face.reviewSkipped ? 1 : 0,
      face.externalFaceId ?? null,
      face.externalProvider ?? null,
    );
}

export class FacesStoreSqlite {
  get(faceId: string): FaceRecord | null {
    const row = getLibraryDb().prepare('SELECT * FROM faces WHERE id = ?').get(faceId);
    return row ? rowToFace(row as Record<string, unknown>) : null;
  }

  getFaceCropMeta(faceId: string): { photoId: string; box: FaceRecord['box'] } | null {
    const row = getLibraryDb()
      .prepare('SELECT photo_id, box_x, box_y, box_w, box_h FROM faces WHERE id = ?')
      .get(faceId) as Record<string, unknown> | undefined;
    if (!row) return null;
    return {
      photoId: String(row.photo_id),
      box: {
        x: Number(row.box_x),
        y: Number(row.box_y),
        w: Number(row.box_w),
        h: Number(row.box_h),
      },
    };
  }

  getByPhoto(photoId: string): FaceRecord[] {
    const rows = getLibraryDb()
      .prepare('SELECT * FROM faces WHERE photo_id = ?')
      .all(photoId) as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  findPhotoIdsWithOverlappingFaces(iouThreshold = 0.4): string[] {
    const rows = getLibraryDb()
      .prepare('SELECT DISTINCT photo_id FROM faces')
      .all() as Array<{ photo_id: string }>;
    const result: string[] = [];
    for (const row of rows) {
      const faces = this.getByPhoto(String(row.photo_id));
      if (hasOverlappingFaceBoxes(faces, iouThreshold)) result.push(String(row.photo_id));
    }
    return result;
  }

  findPhotoIdsWithCorruptFaces(options: { maxFaces?: number } = {}): string[] {
    const maxFaces = options.maxFaces ?? 32;
    const rows = getLibraryDb()
      .prepare('SELECT photo_id, COUNT(*) AS c FROM faces GROUP BY photo_id')
      .all() as Array<{ photo_id: string; c: number }>;
    const result: string[] = [];
    for (const row of rows) {
      if (Number(row.c) > maxFaces) {
        result.push(String(row.photo_id));
        continue;
      }
      const faces = this.getByPhoto(String(row.photo_id));
      if (faces.some((f) => !isValidFaceBox(f.box))) result.push(String(row.photo_id));
    }
    return result;
  }

  getAll(): FaceRecord[] {
    const rows = getLibraryDb().prepare('SELECT * FROM faces').all() as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  countReviewEligibleFaces(locationIds: string[]): number {
    if (locationIds.length === 0) return 0;
    const placeholders = locationIds.map(() => '?').join(', ');
    const row = getLibraryDb()
      .prepare(
        `SELECT COUNT(*) AS c
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE ${reviewBaseWhere(placeholders)}`,
      )
      .get(...locationIds) as { c: number };
    return Number(row.c);
  }

  /** Unassigned review faces with embeddings — eligible for cosine clustering. */
  getReviewClusterCandidates(
    locationIds: string[],
    options: ReviewFacesLoadOptions,
  ): FaceRecord[] {
    if (locationIds.length === 0 || options.skipClusterCandidates) return [];
    const placeholders = locationIds.map(() => '?').join(', ');
    const [embeddingVersion, minConfidence] = reviewClusterCandidateParams(options);
    const rows = getLibraryDb()
      .prepare(
        `SELECT ${REVIEW_FACE_SELECT_WITH_EMBEDDING}
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE ${reviewBaseWhere(placeholders)}
           AND ${reviewClusterCandidateWhere()}
         ORDER BY p.capture_taken_ms DESC NULLS LAST, (f.confidence * f.box_w * f.box_h) DESC, f.id`,
      )
      .all(...locationIds, embeddingVersion, minConfidence) as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  /** Unassigned review faces excluded from clustering — metadata only, no embedding blob. */
  getReviewSingletonFaces(
    locationIds: string[],
    options: ReviewFacesLoadOptions,
  ): FaceRecord[] {
    if (locationIds.length === 0) return [];
    const placeholders = locationIds.map(() => '?').join(', ');
    if (options.skipClusterCandidates) {
      const rows = getLibraryDb()
        .prepare(
          `SELECT ${REVIEW_FACE_SELECT_NO_EMBEDDING}
           FROM faces f
           INNER JOIN photos p ON p.id = f.photo_id
           WHERE ${reviewBaseWhere(placeholders)}`,
        )
        .all(...locationIds) as Array<Record<string, unknown>>;
      return rows.map(rowToFace);
    }
    const [embeddingVersion, minConfidence] = reviewClusterCandidateParams(options);
    const rows = getLibraryDb()
      .prepare(
        `SELECT ${REVIEW_FACE_SELECT_NO_EMBEDDING}
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE ${reviewBaseWhere(placeholders)}
           AND NOT (${reviewClusterCandidateWhere()})`,
      )
      .all(...locationIds, embeddingVersion, minConfidence) as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  getReviewEligibleFaces(locationIds: string[], options: ReviewFacesLoadOptions): FaceRecord[] {
    const candidates = this.getReviewClusterCandidates(locationIds, options);
    const singletons = this.getReviewSingletonFaces(locationIds, options);
    return [...candidates, ...singletons];
  }

  getAssignedFaces(): FaceRecord[] {
    const rows = getLibraryDb()
      .prepare('SELECT * FROM faces WHERE person_id IS NOT NULL')
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  getAssignedFacesForLocations(
    locationIds: string[],
    embeddingVersion?: number,
  ): FaceRecord[] {
    if (locationIds.length === 0) return [];
    const placeholders = locationIds.map(() => '?').join(', ');
    const versionFilter =
      embeddingVersion !== undefined
        ? ` AND COALESCE(f.embedding_version, ${AURAFACE_EMBEDDING_VERSION}) = ?
            AND COALESCE(f.embedding_version, ${AURAFACE_EMBEDDING_VERSION}) != ${CLOUD_FACE_EMBEDDING_VERSION}`
        : '';
    const params =
      embeddingVersion !== undefined
        ? [...locationIds, embeddingVersion]
        : locationIds;
    const rows = getLibraryDb()
      .prepare(
        `SELECT f.id, f.photo_id, f.person_id, f.box_x, f.box_y, f.box_w, f.box_h,
                f.embedding, f.confidence, f.embedding_version, f.review_skipped,
                f.external_face_id, f.external_provider
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE f.person_id IS NOT NULL AND p.location_id IN (${placeholders})${versionFilter}`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  batchGetFacesForReview(faceIds: string[]): Map<string, FaceRecord> {
    const map = new Map<string, FaceRecord>();
    if (faceIds.length === 0) return map;
    const unique = [...new Set(faceIds)];
    const batchSize = 400;
    for (let i = 0; i < unique.length; i += batchSize) {
      const batch = unique.slice(i, i + batchSize);
      const placeholders = batch.map(() => '?').join(', ');
      const rows = getLibraryDb()
        .prepare(
          `SELECT id, photo_id, person_id, review_skipped, box_x, box_y, box_w, box_h,
                  confidence, embedding_version, external_face_id, external_provider
           FROM faces WHERE id IN (${placeholders})`,
        )
        .all(...batch) as Array<Record<string, unknown>>;
      for (const row of rows) {
        const face = rowToFace(row);
        face.embedding = [];
        map.set(face.id, face);
      }
    }
    return map;
  }

  getUnknown(): FaceRecord[] {
    const rows = getLibraryDb()
      .prepare('SELECT * FROM faces WHERE person_id IS NULL')
      .all() as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  getByPerson(personId: string): FaceRecord[] {
    const rows = getLibraryDb()
      .prepare('SELECT * FROM faces WHERE person_id = ?')
      .all(personId) as Array<Record<string, unknown>>;
    return rows.map(rowToFace);
  }

  getPhotoIdsByPerson(personId: string): string[] {
    const rows = getLibraryDb()
      .prepare('SELECT DISTINCT photo_id FROM faces WHERE person_id = ?')
      .all(personId) as Array<{ photo_id: string }>;
    return rows.map((r) => String(r.photo_id));
  }

  getFaceIdsByPerson(personId: string): string[] {
    const rows = getLibraryDb()
      .prepare('SELECT id FROM faces WHERE person_id = ?')
      .all(personId) as Array<{ id: string }>;
    return rows.map((r) => String(r.id));
  }

  /** Aggregated face counts per person — avoids loading embeddings for list views. */
  getPersonStatsMap(): Map<string, { faceCount: number; photoCount: number; firstFaceId?: string }> {
    return this.getPersonStatsMapForLocations(null);
  }

  /** Scoped person stats — only faces on photos in the given locations. */
  getPersonStatsMapForLocations(
    locationIds: string[] | null,
  ): Map<string, { faceCount: number; photoCount: number; firstFaceId?: string }> {
    if (locationIds && locationIds.length === 0) return new Map();
    const locationClause =
      locationIds && locationIds.length > 0
        ? `AND p.location_id IN (${locationIds.map(() => '?').join(', ')})`
        : '';
    const params = locationIds && locationIds.length > 0 ? [...locationIds] : [];
    const rows = getLibraryDb()
      .prepare(
        `SELECT f.person_id,
                COUNT(*) AS face_count,
                COUNT(DISTINCT f.photo_id) AS photo_count,
                MIN(f.id) AS first_face_id
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE f.person_id IS NOT NULL ${locationClause}
         GROUP BY f.person_id`,
      )
      .all(...params) as Array<Record<string, unknown>>;
    const map = new Map<string, { faceCount: number; photoCount: number; firstFaceId?: string }>();
    for (const row of rows) {
      map.set(String(row.person_id), {
        faceCount: Number(row.face_count),
        photoCount: Number(row.photo_count),
        firstFaceId: row.first_face_id ? String(row.first_face_id) : undefined,
      });
    }
    return map;
  }

  /** Sample face IDs for a person in active locations (for thumbnails). */
  getIndexedFaceSampleIds(
    personId: string,
    locationIds: string[],
    preferredId?: string,
    limit = 6,
  ): string[] {
    if (locationIds.length === 0) return [];
    const placeholders = locationIds.map(() => '?').join(', ');
    const rows = getLibraryDb()
      .prepare(
        `SELECT f.id
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE f.person_id = ? AND p.location_id IN (${placeholders})
         ORDER BY CASE WHEN f.id = ? THEN 0 ELSE 1 END, f.id
         LIMIT ?`,
      )
      .all(personId, ...locationIds, preferredId ?? '', limit) as Array<{ id: string }>;
    const picked: string[] = [];
    const seen = new Set<string>();
    for (const row of rows) {
      const id = String(row.id);
      if (seen.has(id)) continue;
      seen.add(id);
      picked.push(id);
    }
    return picked;
  }

  /** Face count for one person in active locations. */
  getFaceCountForPerson(personId: string, locationIds: string[]): number {
    if (locationIds.length === 0) return 0;
    const placeholders = locationIds.map(() => '?').join(', ');
    const row = getLibraryDb()
      .prepare(
        `SELECT COUNT(*) AS c
         FROM faces f
         INNER JOIN photos p ON p.id = f.photo_id
         WHERE f.person_id = ? AND p.location_id IN (${placeholders})`,
      )
      .get(personId, ...locationIds) as { c: number };
    return Number(row.c);
  }

  private touchPhoto(photoId: string): void {
    rebuildAiSummaryForPhoto(photoId);
    rebuildPhotoSearch(photoId);
  }

  private save(): void {
    scheduleLibraryFlush();
  }

  addFace(photoId: string, face: Omit<FaceRecord, 'id' | 'photoId'>): FaceRecord {
    const id = crypto.randomUUID();
    const record: FaceRecord = { id, photoId, ...face };
    upsertFaceRecord(record);
    this.save();
    this.touchPhoto(photoId);
    return record;
  }

  replaceForPhoto(
    photoId: string,
    faces: Omit<FaceRecord, 'id' | 'photoId'>[],
    options?: { preservePriorAssignments?: boolean; skipSummaryRebuild?: boolean },
  ): FaceRecord[] {
    const preservePriorAssignments = options?.preservePriorAssignments !== false;
    const existing = this.getByPhoto(photoId);
    const priorAssignments = preservePriorAssignments
      ? existing.filter((f) => f.personId).map((f) => ({ box: f.box, personId: f.personId! }))
      : [];

    const matches = new Map<number, FaceRecord>();
    const usedExisting = new Set<string>();
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i]!;
      let bestIou = 0;
      let bestPrev: FaceRecord | undefined;
      for (const prev of existing) {
        if (usedExisting.has(prev.id)) continue;
        const iou = faceBoxIoU(face.box, prev.box);
        if (iou >= STABLE_FACE_IOU && iou > bestIou) {
          bestIou = iou;
          bestPrev = prev;
        }
      }
      if (bestPrev) {
        matches.set(i, bestPrev);
        usedExisting.add(bestPrev.id);
      }
    }

    for (const prev of existing) {
      if (usedExisting.has(prev.id)) continue;
      deleteFaceCropForPhoto(prev.id, prev.photoId);
      getLibraryDb().prepare('DELETE FROM faces WHERE id = ?').run(prev.id);
    }

    const created: FaceRecord[] = [];
    for (let i = 0; i < faces.length; i++) {
      const face = faces[i]!;
      let personId = face.personId;
      const matched = matches.get(i);
      if (!personId && preservePriorAssignments && priorAssignments.length > 0) {
        let bestIou = 0;
        let bestPerson: string | undefined;
        for (const prior of priorAssignments) {
          const iou = faceBoxIoU(face.box, prior.box);
          if (iou > bestIou) {
            bestIou = iou;
            bestPerson = prior.personId;
          }
        }
        if (bestIou >= 0.5 && bestPerson) personId = bestPerson;
      }
      if (!personId && matched?.personId) personId = matched.personId;

      const id = matched?.id ?? crypto.randomUUID();
      const record: FaceRecord = {
        id,
        photoId,
        box: face.box,
        embedding: face.embedding,
        confidence: face.confidence,
        embeddingVersion: face.embeddingVersion ?? AURAFACE_EMBEDDING_VERSION,
        ...(personId ? { personId } : {}),
        ...(matched?.reviewSkipped ? { reviewSkipped: true } : {}),
      };
      upsertFaceRecord(record);
      created.push(record);
    }

    this.save();
    if (!options?.skipSummaryRebuild) this.touchPhoto(photoId);
    return created;
  }

  assignPerson(faceId: string, personId: string | undefined): FaceRecord | null {
    const row = getLibraryDb()
      .prepare('SELECT photo_id FROM faces WHERE id = ?')
      .get(faceId) as { photo_id: string } | undefined;
    if (!row) return null;
    getLibraryDb()
      .prepare('UPDATE faces SET person_id = ? WHERE id = ?')
      .run(personId ?? null, faceId);
    this.save();
    this.touchPhoto(String(row.photo_id));
    return this.get(faceId);
  }

  assignPersonBatch(
    faceIds: string[],
    personId: string | undefined,
  ): { faces: FaceRecord[]; photoIds: string[] } {
    const uniqueIds = [...new Set(faceIds)];
    if (uniqueIds.length === 0) return { faces: [], photoIds: [] };

    const placeholders = uniqueIds.map(() => '?').join(', ');
    getLibraryDb()
      .prepare(`UPDATE faces SET person_id = ? WHERE id IN (${placeholders})`)
      .run(personId ?? null, ...uniqueIds);

    const updated = [...this.batchGetFacesForReview(uniqueIds).values()];
    const photoIds = [...new Set(updated.map((face) => face.photoId))];
    this.save();
    for (const photoId of photoIds) this.touchPhoto(photoId);
    return { faces: updated, photoIds };
  }

  setReviewSkipped(faceIds: string[], skipped: boolean): { faces: FaceRecord[]; photoIds: string[] } {
    const uniqueIds = [...new Set(faceIds)];
    const loaded = this.batchGetFacesForReview(uniqueIds);
    const updated: FaceRecord[] = [];
    const photoIds = new Set<string>();
    for (const faceId of uniqueIds) {
      const face = loaded.get(faceId);
      if (!face) continue;
      if (skipped) face.reviewSkipped = true;
      else delete face.reviewSkipped;
      upsertFaceRecord(face);
      updated.push(face);
      photoIds.add(face.photoId);
    }
    if (updated.length > 0) this.save();
    for (const photoId of photoIds) this.touchPhoto(photoId);
    return { faces: updated, photoIds: [...photoIds] };
  }

  reassignAllFromPerson(fromPersonId: string, toPersonId?: string): string[] {
    const photoIds = new Set<string>();
    for (const face of this.getByPerson(fromPersonId)) {
      if (toPersonId) face.personId = toPersonId;
      else delete face.personId;
      upsertFaceRecord(face);
      photoIds.add(face.photoId);
    }
    if (photoIds.size > 0) {
      this.save();
      for (const photoId of photoIds) this.touchPhoto(photoId);
    }
    return [...photoIds];
  }

  clearOrphanPersonIds(validPersonIds: Set<string>): string[] {
    const db = getLibraryDb();
    const affected = db.transaction(() => {
      let rows: Array<{ photo_id: string }>;
      if (validPersonIds.size === 0) {
        rows = db
          .prepare('SELECT DISTINCT photo_id FROM faces WHERE person_id IS NOT NULL')
          .all() as Array<{ photo_id: string }>;
        db.prepare('UPDATE faces SET person_id = NULL WHERE person_id IS NOT NULL').run();
      } else {
        const ids = [...validPersonIds];
        const placeholders = ids.map(() => '?').join(',');
        rows = db
          .prepare(
            `SELECT DISTINCT photo_id FROM faces
             WHERE person_id IS NOT NULL AND person_id NOT IN (${placeholders})`,
          )
          .all(...ids) as Array<{ photo_id: string }>;
        db.prepare(
          `UPDATE faces SET person_id = NULL
           WHERE person_id IS NOT NULL AND person_id NOT IN (${placeholders})`,
        ).run(...ids);
      }
      return rows.map((row) => String(row.photo_id));
    });
    if (affected.length > 0) {
      this.save();
      for (const photoId of affected) this.touchPhoto(photoId);
    }
    return affected;
  }

  deleteForPhoto(photoId: string): void {
    const faces = this.getByPhoto(photoId);
    for (const face of faces) deleteFaceCropForPhoto(face.id, photoId);
    getLibraryDb().prepare('DELETE FROM faces WHERE photo_id = ?').run(photoId);
    this.save();
    this.touchPhoto(photoId);
  }

  getFaceIdsForPhotos(photoIds: string[]): string[] {
    if (photoIds.length === 0) return [];
    const placeholders = photoIds.map(() => '?').join(',');
    const rows = getLibraryDb()
      .prepare(`SELECT id FROM faces WHERE photo_id IN (${placeholders})`)
      .all(...photoIds) as Array<{ id: string }>;
    return rows.map((row) => row.id);
  }

  deleteFace(faceId: string): boolean {
    const face = this.get(faceId);
    if (!face) return false;
    getLibraryDb().prepare('DELETE FROM faces WHERE id = ?').run(faceId);
    this.save();
    this.touchPhoto(face.photoId);
    return true;
  }

  updateFace(
    faceId: string,
    patch: Partial<Pick<FaceRecord, 'box' | 'embedding' | 'confidence' | 'embeddingVersion'>>,
  ): FaceRecord | null {
    const face = this.get(faceId);
    if (!face) return null;
    if (patch.box) face.box = patch.box;
    if (patch.embedding !== undefined) face.embedding = patch.embedding;
    if (patch.confidence !== undefined) face.confidence = patch.confidence;
    if (patch.embeddingVersion !== undefined) face.embeddingVersion = patch.embeddingVersion;
    upsertFaceRecord(face);
    this.save();
    this.touchPhoto(face.photoId);
    return face;
  }

  rekeyPhoto(oldId: string, newId: string): void {
    getLibraryDb().prepare('UPDATE faces SET photo_id = ? WHERE photo_id = ?').run(newId, oldId);
    this.save();
    this.touchPhoto(newId);
  }

  async flush(): Promise<void> {
    flushLibraryDb();
  }
}
