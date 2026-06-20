import * as crypto from 'crypto';
import type { FaceRecord } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { readJson, scheduleJsonWrite, flushJsonWrite, userDataJsonFile } from './jsonStore';
import { rebuildAiSummaryForPhoto } from './aiSummaryCompute';
import { deleteFaceCrop } from './faceCrop';
import { isValidFaceBox } from './faceBox';
import { faceBoxIoU, hasOverlappingFaceBoxes } from './faceOverlap';
import { useSqliteFaces } from '../library/storePlan';
import { initLibraryStore, resetLibraryInitForTests } from '../library/init';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { FacesStoreSqlite } from '../library/facesStoreSqlite';

const STABLE_FACE_IOU = 0.5;

interface FacesFile {
  faces: Record<string, FaceRecord>;
  byPhoto: Record<string, string[]>;
}

export class FacesStore {
  private file = userDataJsonFile('faces.json');
  private data: FacesFile;
  private byPerson: Map<string, string[]> = new Map();

  constructor() {
    this.data = readJson(this.file, { faces: {}, byPhoto: {} });
    this.rebuildPersonIndex();
  }

  private rebuildPersonIndex(): void {
    this.byPerson.clear();
    for (const face of Object.values(this.data.faces)) {
      if (!face.personId) continue;
      const ids = this.byPerson.get(face.personId);
      if (ids) ids.push(face.id);
      else this.byPerson.set(face.personId, [face.id]);
    }
  }

  private trackPerson(face: FaceRecord, previousPersonId?: string): void {
    if (previousPersonId && previousPersonId !== face.personId) {
      const prev = this.byPerson.get(previousPersonId);
      if (prev) {
        const next = prev.filter((id) => id !== face.id);
        if (next.length > 0) this.byPerson.set(previousPersonId, next);
        else this.byPerson.delete(previousPersonId);
      }
    }
    if (face.personId) {
      const ids = this.byPerson.get(face.personId);
      if (ids) {
        if (!ids.includes(face.id)) ids.push(face.id);
      } else {
        this.byPerson.set(face.personId, [face.id]);
      }
    }
  }

  private untrackPerson(faceId: string, personId?: string): void {
    if (!personId) return;
    const ids = this.byPerson.get(personId);
    if (!ids) return;
    const next = ids.filter((id) => id !== faceId);
    if (next.length > 0) this.byPerson.set(personId, next);
    else this.byPerson.delete(personId);
  }

  get(faceId: string): FaceRecord | null {
    return this.data.faces[faceId] ?? null;
  }

  getFaceCropMeta(faceId: string): { photoId: string; box: FaceRecord['box'] } | null {
    const face = this.data.faces[faceId];
    if (!face) return null;
    return { photoId: face.photoId, box: face.box };
  }

  getByPhoto(photoId: string): FaceRecord[] {
    const ids = this.data.byPhoto[photoId] ?? [];
    return ids.map((id) => this.data.faces[id]).filter(Boolean);
  }

  findPhotoIdsWithOverlappingFaces(iouThreshold = 0.4): string[] {
    const result: string[] = [];
    for (const photoId of Object.keys(this.data.byPhoto)) {
      const faces = this.getByPhoto(photoId);
      if (hasOverlappingFaceBoxes(faces, iouThreshold)) result.push(photoId);
    }
    return result;
  }

  findPhotoIdsWithCorruptFaces(options: { maxFaces?: number } = {}): string[] {
    const maxFaces = options.maxFaces ?? 32;
    const result: string[] = [];
    for (const photoId of Object.keys(this.data.byPhoto)) {
      const faces = this.getByPhoto(photoId);
      if (faces.length === 0) continue;
      if (faces.length > maxFaces) {
        result.push(photoId);
        continue;
      }
      if (faces.some((f) => !isValidFaceBox(f.box))) result.push(photoId);
    }
    return result;
  }

  getAll(): FaceRecord[] {
    return Object.values(this.data.faces);
  }

  countReviewEligibleFaces(indexedPhotoIds: Set<string>): number {
    let count = 0;
    for (const face of Object.values(this.data.faces)) {
      if (!face.personId && !face.reviewSkipped && indexedPhotoIds.has(face.photoId)) count++;
    }
    return count;
  }

  getReviewEligibleFaces(indexedPhotoIds: Set<string>): FaceRecord[] {
    return Object.values(this.data.faces).filter(
      (face) => !face.personId && !face.reviewSkipped && indexedPhotoIds.has(face.photoId),
    );
  }

  getAssignedFaces(): FaceRecord[] {
    return Object.values(this.data.faces).filter((face) => !!face.personId);
  }

  batchGetFacesForReview(faceIds: string[]): Map<string, FaceRecord> {
    const map = new Map<string, FaceRecord>();
    for (const id of faceIds) {
      const face = this.data.faces[id];
      if (face) map.set(id, face);
    }
    return map;
  }

  getUnknown(): FaceRecord[] {
    return this.getAll().filter((f) => !f.personId);
  }

  getByPerson(personId: string): FaceRecord[] {
    const ids = this.byPerson.get(personId) ?? [];
    return ids.map((id) => this.data.faces[id]).filter(Boolean);
  }

  getPhotoIdsByPerson(personId: string): string[] {
    const ids = new Set<string>();
    for (const face of this.getByPerson(personId)) {
      ids.add(face.photoId);
    }
    return [...ids];
  }

  getFaceIdsByPerson(personId: string): string[] {
    return [...(this.byPerson.get(personId) ?? [])];
  }

  getPersonStatsMap(): Map<string, { faceCount: number; photoCount: number; firstFaceId?: string }> {
    const map = new Map<string, { faceCount: number; photoCount: number; firstFaceId?: string }>();
    for (const [personId, faceIds] of this.byPerson) {
      const photoIds = new Set<string>();
      for (const faceId of faceIds) {
        const face = this.data.faces[faceId];
        if (face) photoIds.add(face.photoId);
      }
      map.set(personId, {
        faceCount: faceIds.length,
        photoCount: photoIds.size,
        firstFaceId: faceIds[0],
      });
    }
    return map;
  }

  private touchPhoto(photoId: string): void {
    rebuildAiSummaryForPhoto(photoId);
  }

  addFace(photoId: string, face: Omit<FaceRecord, 'id' | 'photoId'>): FaceRecord {
    const id = crypto.randomUUID();
    const record: FaceRecord = { id, photoId, ...face };
    this.data.faces[id] = record;
    if (!this.data.byPhoto[photoId]) this.data.byPhoto[photoId] = [];
    this.data.byPhoto[photoId].push(id);
    this.trackPerson(record);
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
      ? existing
          .filter((f) => f.personId)
          .map((f) => ({ box: f.box, personId: f.personId! }))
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
      if (prev.personId) this.untrackPerson(prev.id, prev.personId);
      delete this.data.faces[prev.id];
      deleteFaceCrop(prev.id);
    }
    delete this.data.byPhoto[photoId];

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
        if (bestIou >= 0.5 && bestPerson) {
          personId = bestPerson;
        }
      }
      if (!personId && matched?.personId) {
        personId = matched.personId;
      }

      const reviewSkipped = matched?.reviewSkipped;

      const id = matched?.id ?? crypto.randomUUID();
      const record: FaceRecord = {
        id,
        photoId,
        box: face.box,
        embedding: face.embedding,
        confidence: face.confidence,
        embeddingVersion: face.embeddingVersion ?? CURRENT_EMBEDDING_VERSION,
        ...(personId ? { personId } : {}),
        ...(reviewSkipped ? { reviewSkipped: true } : {}),
      };
      this.data.faces[id] = record;
      this.trackPerson(record, matched?.personId);
      created.push(record);
    }
    if (created.length > 0) {
      this.data.byPhoto[photoId] = created.map((f) => f.id);
    }
    this.save();
    if (!options?.skipSummaryRebuild) {
      this.touchPhoto(photoId);
    }
    return created;
  }

  assignPerson(faceId: string, personId: string | undefined): FaceRecord | null {
    const face = this.data.faces[faceId];
    if (!face) return null;
    const previousPersonId = face.personId;
    if (personId) face.personId = personId;
    else delete face.personId;
    this.trackPerson(face, previousPersonId);
    this.save();
    this.touchPhoto(face.photoId);
    return face;
  }

  /** Assign multiple faces to one person (or clear) in a single save. */
  assignPersonBatch(
    faceIds: string[],
    personId: string | undefined,
  ): { faces: FaceRecord[]; photoIds: string[] } {
    const updated: FaceRecord[] = [];
    const photoIds = new Set<string>();
    for (const faceId of faceIds) {
      const face = this.data.faces[faceId];
      if (!face) continue;
      const previousPersonId = face.personId;
      if (personId) face.personId = personId;
      else delete face.personId;
      this.trackPerson(face, previousPersonId);
      updated.push(face);
      photoIds.add(face.photoId);
    }
    if (updated.length > 0) {
      this.save();
      for (const photoId of photoIds) this.touchPhoto(photoId);
    }
    return { faces: updated, photoIds: [...photoIds] };
  }

  setReviewSkipped(faceIds: string[], skipped: boolean): { faces: FaceRecord[]; photoIds: string[] } {
    const updated: FaceRecord[] = [];
    const photoIds = new Set<string>();
    for (const faceId of faceIds) {
      const face = this.data.faces[faceId];
      if (!face) continue;
      if (skipped) face.reviewSkipped = true;
      else delete face.reviewSkipped;
      updated.push(face);
      photoIds.add(face.photoId);
    }
    if (updated.length > 0) {
      this.save();
      for (const photoId of photoIds) this.touchPhoto(photoId);
    }
    return { faces: updated, photoIds: [...photoIds] };
  }

  /** Reassign every face from one person to another (or clear assignments when toPersonId is omitted). */
  reassignAllFromPerson(fromPersonId: string, toPersonId?: string): string[] {
    const photoIds = new Set<string>();
    let changed = false;
    for (const face of this.getByPerson(fromPersonId)) {
      const previousPersonId = face.personId;
      if (toPersonId) face.personId = toPersonId;
      else delete face.personId;
      this.trackPerson(face, previousPersonId);
      photoIds.add(face.photoId);
      changed = true;
    }
    if (changed) {
      this.save();
      for (const photoId of photoIds) this.touchPhoto(photoId);
    }
    return [...photoIds];
  }

  /** Clear face assignments that reference people who no longer exist. */
  clearOrphanPersonIds(validPersonIds: Set<string>): string[] {
    const photoIds = new Set<string>();
    let changed = false;
    for (const face of this.getAll()) {
      if (face.personId && !validPersonIds.has(face.personId)) {
        this.untrackPerson(face.id, face.personId);
        delete face.personId;
        photoIds.add(face.photoId);
        changed = true;
      }
    }
    if (changed) {
      this.save();
      for (const photoId of photoIds) this.touchPhoto(photoId);
    }
    return [...photoIds];
  }

  deleteForPhoto(photoId: string): void {
    const ids = this.data.byPhoto[photoId] ?? [];
    for (const id of ids) {
      const face = this.data.faces[id];
      if (face?.personId) this.untrackPerson(id, face.personId);
      delete this.data.faces[id];
    }
    delete this.data.byPhoto[photoId];
    this.save();
    this.touchPhoto(photoId);
  }

  deleteFace(faceId: string): boolean {
    const face = this.data.faces[faceId];
    if (!face) return false;
    if (face.personId) this.untrackPerson(faceId, face.personId);
    delete this.data.faces[faceId];
    const list = this.data.byPhoto[face.photoId];
    if (list) {
      const next = list.filter((id) => id !== faceId);
      if (next.length > 0) this.data.byPhoto[face.photoId] = next;
      else delete this.data.byPhoto[face.photoId];
    }
    this.save();
    this.touchPhoto(face.photoId);
    return true;
  }

  updateFace(
    faceId: string,
    patch: Partial<Pick<FaceRecord, 'box' | 'embedding' | 'confidence' | 'embeddingVersion'>>,
  ): FaceRecord | null {
    const face = this.data.faces[faceId];
    if (!face) return null;
    if (patch.box) face.box = patch.box;
    if (patch.embedding) face.embedding = patch.embedding;
    if (patch.confidence !== undefined) face.confidence = patch.confidence;
    if (patch.embeddingVersion !== undefined) face.embeddingVersion = patch.embeddingVersion;
    this.save();
    this.touchPhoto(face.photoId);
    return face;
  }

  rekeyPhoto(oldId: string, newId: string): void {
    const faceIds = this.data.byPhoto[oldId];
    if (!faceIds) return;
    delete this.data.byPhoto[oldId];
    this.data.byPhoto[newId] = faceIds;
    for (const faceId of faceIds) {
      const face = this.data.faces[faceId];
      if (face) face.photoId = newId;
    }
    this.save();
    this.touchPhoto(newId);
  }

  private save(): void {
    scheduleJsonWrite(this.file, this.data);
  }

  async flush(): Promise<void> {
    await flushJsonWrite(this.file);
  }
}

let shared: FacesStore | FacesStoreSqlite | null = null;

export function getFacesStore(): FacesStore | FacesStoreSqlite {
  if (useSqliteFaces()) {
    initLibraryStore();
    if (!shared || !(shared instanceof FacesStoreSqlite)) {
      shared = new FacesStoreSqlite();
    }
    return shared;
  }
  if (!shared || shared instanceof FacesStoreSqlite) {
    shared = new FacesStore();
  }
  return shared;
}

export function countReviewEligibleFacesForScope(
  locationIds: string[],
  indexedPhotoIds: Set<string>,
): number {
  const store = getFacesStore();
  if (store instanceof FacesStoreSqlite) {
    return store.countReviewEligibleFaces(locationIds);
  }
  return store.countReviewEligibleFaces(indexedPhotoIds);
}

export function loadReviewEligibleFacesForScope(
  locationIds: string[],
  indexedPhotoIds: Set<string>,
): FaceRecord[] {
  const store = getFacesStore();
  if (store instanceof FacesStoreSqlite) {
    return store.getReviewEligibleFaces(locationIds);
  }
  return store.getReviewEligibleFaces(indexedPhotoIds);
}

export function loadAssignedFaces(): FaceRecord[] {
  return getFacesStore().getAssignedFaces();
}

export function batchGetFacesForReview(faceIds: string[]): Map<string, FaceRecord> {
  return getFacesStore().batchGetFacesForReview(faceIds);
}

/** Test-only: reset singleton so configurePaths takes effect. */
export function resetFacesStoreForTests(): void {
  shared = null;
  resetLibraryDbForTests();
  resetLibraryInitForTests();
}

export function rekeyFaces(oldId: string, newId: string): void {
  getFacesStore().rekeyPhoto(oldId, newId);
}

export async function flushFacesStore(): Promise<void> {
  await getFacesStore().flush();
}
