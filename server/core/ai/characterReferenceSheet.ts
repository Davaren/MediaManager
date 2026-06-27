import * as fs from 'fs';
import sharp from 'sharp';
import type { FaceRecord, MediaKind, PhotoSummary, PhotosQueryOptions } from '../../../src/shared/types';
import type {
  CharacterSheetBuildRequest,
  CharacterSheetSamplingOptions,
  CharacterSheetSlot,
  CharacterSheetSlotAssignRequest,
  PersonCharacterReferenceSheet,
} from '../../../src/shared/characterSheet';
import { CHARACTER_SHEET_DEFAULT_RECENT_PHOTO_LIMIT } from '../../../src/shared/characterSheet';
import { parseAgentDateRangeArgs } from '../../../src/shared/dateRangeQuery';
import {
  isOnlyDetectedFaceForPerson,
  isSoloAssignedPerson,
} from '../../../src/shared/assignedPeopleCount';
import {
  CHARACTER_SHEET_SLOT_DEFINITIONS,
  CHARACTER_SHEET_STILL_SLOT_KEYS,
  CHARACTER_SHEET_VIDEO_SLOT_KEYS,
  getCharacterSheetSlotDefinition,
} from './characterSheetSlots';
import { eraKeyFromSampling, validateSamplingScope } from './characterSheetEraKey';
import {
  createEmptySheet,
  panelPath,
  panelRelPath,
  panelSourcePath,
  readManifest,
  readSheet,
  upsertManifestEntry,
  writeSheet,
} from './characterSheetStorage';
import { getFacesStore } from './facesStore';
import { getPeopleStore } from './peopleStore';
import { estimatePoseFromFaceBox, poseLabelFromEstimate } from './characterSheetPoseEstimate';
import { writePersonAvatarCrop, resolveFaceAnalysisInput } from './faceCrop';
import { decodeSemaphore } from '../semaphore';

export interface CharacterSheetQueryDeps {
  queryPhotos(options: PhotosQueryOptions): { sections: Array<{ photos: PhotoSummary[] }> };
  getPhotoKind(photoId: string): MediaKind | undefined;
  resolvePhotoSourcePath(photoId: string): Promise<string | null>;
}

interface ScoredCandidate {
  photoId: string;
  faceId: string;
  face: FaceRecord;
  score: number;
  sortDate: number;
}

function photoSortDate(photo: PhotoSummary): number {
  return photo.metadata?.dateTakenMs ?? photo.mtimeMs ?? 0;
}

function buildScopedPhotoQuery(
  personId: string,
  sampling: CharacterSheetSamplingOptions,
): PhotosQueryOptions {
  const options: PhotosQueryOptions = {
    personIds: [personId],
    sort: 'date-desc',
    limit: sampling.recentPhotoLimit ?? CHARACTER_SHEET_DEFAULT_RECENT_PHOTO_LIMIT,
  };
  const dateResult = parseAgentDateRangeArgs({
    year: sampling.year,
    dateFrom: sampling.dateFrom,
    dateTo: sampling.dateTo,
  });
  if (!('error' in dateResult)) {
    if (dateResult.dateFromMs !== undefined) options.dateFromMs = dateResult.dateFromMs;
    if (dateResult.dateToMs !== undefined) options.dateToMs = dateResult.dateToMs;
    if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
      options.limit = 500;
    }
  }
  return options;
}

function scoreFaceForReference(
  photoId: string,
  face: FaceRecord,
  personId: string,
  representativeFaceId?: string,
): number {
  const faces = getFacesStore().getByPhoto(photoId);
  const otherNamed = faces.filter((f) => f.personId && f.personId !== personId).length;
  const soloAssigned = isSoloAssignedPerson(faces, personId);
  const soloDetected = isOnlyDetectedFaceForPerson(faces, personId);
  let score = 0;
  if (soloDetected) score += 200;
  else if (soloAssigned) score += 40;
  score -= otherNamed * 80;
  if (face.id === representativeFaceId) score += 80;
  score += face.box.w * face.box.h * 20;
  score += face.confidence ?? 0;
  return score;
}

function collectCandidates(
  personId: string,
  photos: PhotoSummary[],
  deps: CharacterSheetQueryDeps,
): ScoredCandidate[] {
  const facesStore = getFacesStore();
  const representativeFaceId = getPeopleStore().get(personId)?.representativeFaceId;
  const candidates: ScoredCandidate[] = [];
  const seenPhotoIds = new Set<string>();

  for (const photo of photos) {
    if (seenPhotoIds.has(photo.id)) continue;
    seenPhotoIds.add(photo.id);
    const faces = facesStore.getByPhoto(photo.id).filter((f) => f.personId === personId);
    if (faces.length === 0) continue;
    const best = faces.reduce((a, b) =>
      scoreFaceForReference(photo.id, b, personId, representativeFaceId) >
      scoreFaceForReference(photo.id, a, personId, representativeFaceId)
        ? b
        : a,
    );
    candidates.push({
      photoId: photo.id,
      faceId: best.id,
      face: best,
      score: scoreFaceForReference(photo.id, best, personId, representativeFaceId),
      sortDate: photoSortDate(photo),
    });
  }

  candidates.sort((a, b) => b.sortDate - a.sortDate || b.score - a.score);
  return candidates;
}

function faceAreaRatio(face: FaceRecord): number {
  return face.box.w * face.box.h;
}

function assignSlotHeuristic(
  slotKey: string,
  candidates: ScoredCandidate[],
  usedPhotoIds: Set<string>,
  usedFaceIds: Set<string>,
  deps: CharacterSheetQueryDeps,
): ScoredCandidate | null {
  const available = candidates.filter(
    (c) => !usedPhotoIds.has(c.photoId) && !usedFaceIds.has(c.faceId),
  );
  if (available.length === 0) return null;

  const pick = (predicate: (c: ScoredCandidate) => boolean): ScoredCandidate | null => {
    const match = available.find(predicate);
    return match ?? null;
  };

  if (slotKey.startsWith('face_front') || slotKey.startsWith('expr_')) {
    return available.sort((a, b) => b.score - a.score)[0] ?? null;
  }
  if (slotKey.includes('profile_left')) {
    return pick((c) => c.face.box.x < 0.35) ?? available[0] ?? null;
  }
  if (slotKey.includes('profile_right')) {
    return pick((c) => c.face.box.x + c.face.box.w > 0.65) ?? available[0] ?? null;
  }
  if (slotKey.includes('three_quarter_left')) {
    return pick((c) => c.face.box.x < 0.45) ?? available[0] ?? null;
  }
  if (slotKey.includes('three_quarter_right')) {
    return pick((c) => c.face.box.x > 0.35) ?? available[0] ?? null;
  }
  if (slotKey.includes('looking_up')) {
    return pick((c) => c.face.box.y < 0.35) ?? available[0] ?? null;
  }
  if (slotKey.includes('looking_down')) {
    return pick((c) => c.face.box.y > 0.35) ?? available[0] ?? null;
  }
  if (slotKey.startsWith('body_full')) {
    const full = available.filter((c) => faceAreaRatio(c.face) < 0.08);
    return (full.sort((a, b) => a.score - b.score)[0] ?? available[0]) ?? null;
  }
  if (slotKey.startsWith('body_upper')) {
    const upper = available.filter((c) => faceAreaRatio(c.face) >= 0.04 && faceAreaRatio(c.face) < 0.15);
    return (upper.sort((a, b) => b.score - a.score)[0] ?? available[0]) ?? null;
  }
  if (slotKey.startsWith('body_seated')) {
    return available.sort((a, b) => b.score - a.score)[1] ?? available[0] ?? null;
  }
  if (slotKey.startsWith('video_motion')) {
    const video = available.filter((c) => deps.getPhotoKind(c.photoId) === 'video');
    return video[0] ?? null;
  }
  return available[0] ?? null;
}

async function materializeBodyPanel(
  destPath: string,
  sourcePath: string,
  photoId: string,
  kind: MediaKind,
): Promise<boolean> {
  let input = sourcePath;
  let tempPath: string | null = null;
  ({ input, tempPath } = await resolveFaceAnalysisInput(kind, sourcePath, photoId));
  const tmp = `${destPath}.tmp-${process.pid}`;
  try {
    await decodeSemaphore.acquire(async () => {
      await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: false })
        .jpeg({ quality: 88 })
        .toFile(tmp);
    });
    fs.renameSync(tmp, destPath);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return false;
  } finally {
    if (tempPath) {
      try {
        fs.unlinkSync(tempPath);
      } catch {}
    }
  }
}

export async function materializeSlotPanel(
  personId: string,
  eraKey: PersonCharacterReferenceSheet['eraKey'],
  slot: CharacterSheetSlot,
  deps: CharacterSheetQueryDeps,
): Promise<boolean> {
  if (!slot.photoId || !slot.faceId) return false;
  const face = getFacesStore().get(slot.faceId);
  if (!face) return false;
  const sourcePath = await deps.resolvePhotoSourcePath(slot.photoId);
  if (!sourcePath) return false;
  const kind = deps.getPhotoKind(slot.photoId) ?? 'photo';
  const dest = panelPath(personId, eraKey, slot.key);
  const def = getCharacterSheetSlotDefinition(slot.key);
  const isBody = def?.category === 'body_pose';

  let ok = false;
  if (isBody) {
    ok = await materializeBodyPanel(dest, sourcePath, slot.photoId, kind);
  } else {
    ok = await writePersonAvatarCrop(dest, sourcePath, face.box, slot.photoId, null, kind);
  }
  if (ok) {
    try {
      fs.copyFileSync(dest, panelSourcePath(personId, eraKey, slot.key));
    } catch {}
    slot.cropRelPath = panelRelPath(slot.key);
  }
  return ok;
}

function buildAssignments(
  candidates: ScoredCandidate[],
  deps: CharacterSheetQueryDeps,
  stillOnly = true,
): Map<string, ScoredCandidate> {
  const keys = stillOnly
    ? CHARACTER_SHEET_STILL_SLOT_KEYS
    : [...CHARACTER_SHEET_STILL_SLOT_KEYS, ...CHARACTER_SHEET_VIDEO_SLOT_KEYS];
  const usedPhotoIds = new Set<string>();
  const usedFaceIds = new Set<string>();
  const assignments = new Map<string, ScoredCandidate>();

  const expressionKeys = keys.filter((k) => k.startsWith('expr_'));
  const faceKeys = keys.filter((k) => k.startsWith('face_'));
  const bodyKeys = keys.filter((k) => k.startsWith('body_'));
  const videoKeys = keys.filter((k) => k.startsWith('video_'));

  for (const key of [...faceKeys, ...bodyKeys, ...expressionKeys, ...videoKeys]) {
    const picked = assignSlotHeuristic(key, candidates, usedPhotoIds, usedFaceIds, deps);
    if (!picked) continue;
    assignments.set(key, picked);
    usedPhotoIds.add(picked.photoId);
    usedFaceIds.add(picked.faceId);
  }
  return assignments;
}

export function sampleCharacterSheetSlots(
  personId: string,
  candidates: ScoredCandidate[],
  deps: CharacterSheetQueryDeps,
): CharacterSheetSlot[] {
  const assignments = buildAssignments(candidates, deps, true);
  return CHARACTER_SHEET_SLOT_DEFINITIONS.map((def) => {
    const picked = assignments.get(def.key);
    if (!picked) {
      return {
        key: def.key,
        category: def.category,
        label: def.label,
        source: 'empty' as const,
      };
    }
    return {
      key: def.key,
      category: def.category,
      label: def.label,
      photoId: picked.photoId,
      faceId: picked.faceId,
      poseLabel: poseLabelFromEstimate(estimatePoseFromFaceBox(picked.face)),
      source: 'library' as const,
      autoMatched: true,
      confidence: picked.score / 300,
    };
  });
}

export async function buildCharacterReferenceSheet(
  personId: string,
  request: CharacterSheetBuildRequest,
  deps: CharacterSheetQueryDeps,
): Promise<{ sheet: PersonCharacterReferenceSheet; eraKey: string; warnings: string[] } | { error: string }> {
  const person = getPeopleStore().get(personId);
  if (!person) return { error: 'Person not found.' };
  if (person.isPlaceholder) {
    return { error: 'Confirm and name this person before building a character sheet.' };
  }

  const sampling = request.sampling ?? {};
  const manifest = readManifest(personId);
  const validation = validateSamplingScope(
    sampling,
    manifest.sheets.map((s) => s.eraKey),
    request.customSlug,
    request.replaceExisting ?? false,
  );
  if ('error' in validation) return { error: validation.error };
  const eraKey = validation.eraKey;

  const existing = readSheet(personId, eraKey);
  const preserveManual = request.preserveManualSlots !== false;
  const manualByKey = new Map<string, CharacterSheetSlot>();
  if (existing && preserveManual) {
    for (const slot of existing.slots) {
      if (slot.autoMatched === false && slot.photoId) {
        manualByKey.set(slot.key, slot);
      }
    }
  }

  const query = buildScopedPhotoQuery(personId, sampling);
  const result = deps.queryPhotos(query);
  const photos = result.sections.flatMap((s) => s.photos);
  const candidates = collectCandidates(personId, photos, deps);
  const warnings: string[] = [];
  if (candidates.length === 0) {
    return { error: 'No usable face photos found for this person in the selected scope.' };
  }
  if (candidates.length < 4) {
    warnings.push('Few photos available — some slots may remain empty.');
  }

  let slots = sampleCharacterSheetSlots(personId, candidates, deps);
  if (manualByKey.size > 0) {
    slots = slots.map((slot) => manualByKey.get(slot.key) ?? slot);
  }

  const sheet: PersonCharacterReferenceSheet = {
    personId,
    eraKey,
    version: 1,
    buildMode: request.buildMode,
    sampling,
    normalization: request.normalization,
    updatedAt: Date.now(),
    slots,
  };

  for (const slot of sheet.slots) {
    if (slot.source === 'empty' || !slot.photoId) continue;
    await materializeSlotPanel(personId, eraKey, slot, deps);
  }

  writeSheet(sheet);
  upsertManifestEntry(manifest, sheet, sampling.label);

  return { sheet, eraKey, warnings };
}

export async function assignCharacterSheetSlot(
  personId: string,
  eraKey: PersonCharacterReferenceSheet['eraKey'],
  slotKey: string,
  assign: CharacterSheetSlotAssignRequest,
  deps: CharacterSheetQueryDeps,
): Promise<{ sheet: PersonCharacterReferenceSheet } | { error: string }> {
  const def = getCharacterSheetSlotDefinition(slotKey);
  if (!def) return { error: `Unknown slot: ${slotKey}` };

  let sheet = readSheet(personId, eraKey);
  const manifest = readManifest(personId);
  if (!sheet) {
    sheet = createEmptySheet(personId, eraKey);
  }

  const faceId =
    assign.faceId ??
    getFacesStore()
      .getByPhoto(assign.photoId)
      .find((f) => f.personId === personId)?.id;
  if (!faceId && def.category !== 'video') {
    return { error: 'No assigned face found for this photo.' };
  }

  const nextSlot: CharacterSheetSlot = {
    key: slotKey,
    category: def.category,
    label: def.label,
    photoId: assign.photoId,
    faceId,
    videoTimestampMs: assign.videoTimestampMs,
    source: def.category === 'video' ? 'video_frame' : 'library',
    autoMatched: false,
    confidence: 1,
  };

  await materializeSlotPanel(personId, eraKey, nextSlot, deps);

  sheet.slots = sheet.slots.map((s) => (s.key === slotKey ? nextSlot : s));
  sheet.updatedAt = Date.now();
  writeSheet(sheet);
  upsertManifestEntry(manifest, sheet);

  return { sheet };
}

export { buildScopedPhotoQuery, collectCandidates, eraKeyFromSampling };
