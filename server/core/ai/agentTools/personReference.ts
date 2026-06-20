import * as fs from 'fs';
import { isSoloAssignedPerson } from '../../../../src/shared/assignedPeopleCount';
import type { PersonWithStats, PhotosQueryOptions } from '../../../../src/shared/types';
import { parseAgentDateRangeArgs } from '../../../../src/shared/dateRangeQuery';
import { resolvePersonNames } from '../../../../src/shared/assistantSearch';
import { getFaceReferenceBuffer, upscalePortraitReferenceBuffer } from '../faceCrop';
import { getFacesStore } from '../facesStore';
import { getPeopleStore } from '../peopleStore';
import { hasPersonAvatar, personAvatarPath } from '../personAvatar';
import type { LibraryAssistantDeps } from './execute';

export interface PersonReferenceResult {
  photoId?: string;
  faceId?: string;
  avatarPath?: string;
  referenceImageBase64?: string;
  personId?: string;
  personName: string;
}

export interface PersonReferenceArgs {
  personId?: string;
  personNames?: string[];
  referenceSource?: 'auto' | 'avatar' | 'photo';
  referencePhotoId?: string;
  year?: number;
  dateFrom?: string;
  dateTo?: string;
  relativeDate?: string;
  search?: string;
}

function hasDateConstraint(args: PersonReferenceArgs): boolean {
  return (
    args.year !== undefined ||
    args.dateFrom !== undefined ||
    args.dateTo !== undefined ||
    args.relativeDate !== undefined
  );
}

function buildPersonPhotoQuery(
  personIds: string[],
  args: PersonReferenceArgs,
  limit = 20,
): PhotosQueryOptions {
  const options: PhotosQueryOptions = {
    personIds,
    limit,
    sort: 'date-desc',
  };
  if (args.search?.trim()) options.search = args.search.trim();
  const dateResult = parseAgentDateRangeArgs(args);
  if (!('error' in dateResult)) {
    if (dateResult.dateFromMs !== undefined) options.dateFromMs = dateResult.dateFromMs;
    if (dateResult.dateToMs !== undefined) options.dateToMs = dateResult.dateToMs;
  }
  return options;
}

function pickBestPersonFace(faces: FaceRecord[]): FaceRecord {
  return faces.reduce((best, face) => {
    const area = face.box.w * face.box.h;
    const bestArea = best.box.w * best.box.h;
    if (area > bestArea) return face;
    if (area === bestArea && (face.confidence ?? 0) > (best.confidence ?? 0)) return face;
    return best;
  });
}

function scorePhotoForPersonReference(
  photoId: string,
  personId: string,
  representativeFaceId?: string,
): { faceId: string; score: number } | null {
  const faces = getFacesStore().getByPhoto(photoId);
  const personFaces = faces.filter((face) => face.personId === personId);
  if (personFaces.length === 0) return null;

  const otherNamedFaces = faces.filter(
    (face) => face.personId && face.personId !== personId,
  ).length;
  const soloAssigned = isSoloAssignedPerson(faces, personId);
  const face = pickBestPersonFace(personFaces);

  let score = 0;
  if (soloAssigned) score += 100;
  score -= otherNamedFaces * 40;
  if (face.id === representativeFaceId) score += 80;
  score += face.box.w * face.box.h * 20;
  score += face.confidence ?? 0;

  return { faceId: face.id, score };
}

function pickBestPersonReferencePhoto(
  personId: string,
  args: PersonReferenceArgs,
  deps: LibraryAssistantDeps,
): { photoId: string; faceId: string } | null {
  const representativeFaceId = getPeopleStore().get(personId)?.representativeFaceId;
  const result = deps.queryPhotos(buildPersonPhotoQuery([personId], args));
  const photos = result.sections.flatMap((section) => section.photos);

  let best: { photoId: string; faceId: string; score: number } | null = null;
  for (const photo of photos) {
    const scored = scorePhotoForPersonReference(photo.id, personId, representativeFaceId);
    if (!scored) continue;
    if (!best || scored.score > best.score) {
      best = { photoId: photo.id, faceId: scored.faceId, score: scored.score };
    }
  }

  return best ? { photoId: best.photoId, faceId: best.faceId } : null;
}

async function loadAvatarReferenceBase64(
  personId: string,
  avatarPathOverride?: string | null,
): Promise<string | undefined> {
  const path =
    avatarPathOverride ??
    (hasPersonAvatar(personId) ? personAvatarPath(personId) : null);
  if (!path) return undefined;
  try {
    const buffer = await upscalePortraitReferenceBuffer(path);
    if (buffer) return buffer.toString('base64');
    return fs.readFileSync(path).toString('base64');
  } catch {
    return undefined;
  }
}

async function loadFaceReferenceBase64(
  photoId: string,
  faceId: string,
  getPhotoFilePath: (id: string) => string | null,
): Promise<string | undefined> {
  const face = getFacesStore().get(faceId);
  if (!face || face.photoId !== photoId) return undefined;

  const filePath = getPhotoFilePath(photoId);
  if (!filePath) return undefined;

  const buffer = await getFaceReferenceBuffer(filePath, face.box, photoId);
  return buffer?.toString('base64');
}

async function resolvePersonFaceReference(
  personId: string,
  photoId: string,
  faceId: string,
  getPhotoFilePath: (id: string) => string | null,
): Promise<PersonReferenceResult | null> {
  const referenceImageBase64 = await loadFaceReferenceBase64(photoId, faceId, getPhotoFilePath);
  if (!referenceImageBase64) return null;

  return {
    photoId,
    faceId,
    personId,
    personName: '',
    referenceImageBase64,
  };
}

export async function resolvePersonReference(
  args: PersonReferenceArgs,
  people: PersonWithStats[],
  deps: LibraryAssistantDeps,
  getPersonAvatarPath: (personId: string) => string | null,
): Promise<PersonReferenceResult | { error: string }> {
  let personId = args.personId?.trim();
  let personName = '';

  if (!personId && args.personNames?.length) {
    const resolution = resolvePersonNames(args.personNames, people);
    if (resolution.ambiguous.length > 0) {
      return { error: `Which "${resolution.ambiguous[0].name}" did you mean?` };
    }
    if (resolution.ids.length === 0) {
      return { error: `Unknown person: ${args.personNames.join(', ')}` };
    }
    personId = resolution.ids[0];
    personName =
      people.find((p) => p.id === personId)?.name ?? args.personNames[0] ?? 'Unknown';
  } else if (personId) {
    personName = people.find((p) => p.id === personId)?.name ?? personId;
  }

  if (!personId) {
    return { error: 'Person not specified.' };
  }

  const source = args.referenceSource ?? 'auto';
  const dateConstrained = hasDateConstraint(args);
  const getPhotoFilePath = deps.getPhotoFilePath;

  if (args.referencePhotoId?.trim()) {
    const photoId = args.referencePhotoId.trim();
    if (getPhotoFilePath) {
      const representativeFaceId = getPeopleStore().get(personId)?.representativeFaceId;
      const scored = scorePhotoForPersonReference(photoId, personId, representativeFaceId);
      if (scored) {
        const faceRef = await resolvePersonFaceReference(
          personId,
          photoId,
          scored.faceId,
          getPhotoFilePath,
        );
        if (faceRef) return { ...faceRef, personName };
      }
    }
    return { photoId, personId, personName };
  }

  if (source === 'avatar') {
    const avatarPath = getPersonAvatarPath(personId);
    const referenceImageBase64 = await loadAvatarReferenceBase64(personId, avatarPath);
    if (avatarPath && referenceImageBase64) {
      return { avatarPath, personId, personName, referenceImageBase64 };
    }
    return { error: `No avatar available for ${personName}.` };
  }

  if (getPhotoFilePath) {
    const picked = pickBestPersonReferencePhoto(personId, args, deps);
    if (picked) {
      const faceRef = await resolvePersonFaceReference(
        personId,
        picked.photoId,
        picked.faceId,
        getPhotoFilePath,
      );
      if (faceRef) return { ...faceRef, personName };
    }
  } else {
    const result = deps.queryPhotos(buildPersonPhotoQuery([personId], args, 1));
    const photo = result.sections.flatMap((section) => section.photos)[0];
    if (photo) {
      return { photoId: photo.id, personId, personName };
    }
  }

  if (source === 'auto') {
    const avatarPath = getPersonAvatarPath(personId);
    const referenceImageBase64 = await loadAvatarReferenceBase64(personId, avatarPath);
    if (avatarPath && referenceImageBase64) {
      return { avatarPath, personId, personName, referenceImageBase64 };
    }
  }

  if (getPhotoFilePath) {
    const result = deps.queryPhotos(buildPersonPhotoQuery([personId], args, 1));
    const photo = result.sections.flatMap((section) => section.photos)[0];
    if (photo) {
      return { photoId: photo.id, personId, personName };
    }
  }

  return {
    error: dateConstrained
      ? `No photos of ${personName} found for that date range.`
      : `No photos found for ${personName}.`,
  };
}

export function enrichGenerationPrompt(personName: string, prompt: string): string {
  const trimmed = prompt.trim();
  const identityLead = personName
    ? `Same person as the reference photo. Preserve ${personName}'s facial features, face shape, skin tone, and likeness exactly. `
    : 'Same person as the reference photo. Preserve their facial features and likeness exactly. ';
  if (!personName) return `${identityLead}${trimmed}`.trim();
  if (trimmed.toLowerCase().includes(personName.toLowerCase())) {
    return `${identityLead}${trimmed}`.trim();
  }
  return `${identityLead}Portrait of ${personName}. ${trimmed}`.trim();
}
