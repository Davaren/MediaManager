import * as fs from 'fs';
import * as path from 'path';
import type { FaceBox } from '../../../src/shared/types';
import { isValidAvatarCropBox } from '../../../src/shared/avatarCrop';
import { writePersonAvatarCrop } from './faceCrop';
import { copyAvatarEmbeddingFromFace } from './personAvatarEmbedding';
import { getFacesStore } from './facesStore';
import { getPeopleStore } from './peopleStore';
import { resolvePersonAvatarPhotoSource } from './personAvatarPhoto';
import { getUserDataDir } from '../paths';

function getAvatarDir(): string {
  const dir = path.join(getUserDataDir(), 'person-avatars');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function personAvatarPath(personId: string): string {
  return path.join(getAvatarDir(), `${personId}.jpg`);
}

function isValidAvatarFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 64;
  } catch {
    return false;
  }
}

const avatarExistsCache = new Map<string, boolean>();

export function invalidatePersonAvatarCache(personId?: string): void {
  if (personId) avatarExistsCache.delete(personId);
  else avatarExistsCache.clear();
}

export function hasPersonAvatar(personId: string): boolean {
  let cached = avatarExistsCache.get(personId);
  if (cached === undefined) {
    cached = isValidAvatarFile(personAvatarPath(personId));
    avatarExistsCache.set(personId, cached);
  }
  return cached;
}

export async function generatePersonAvatar(
  personId: string,
  faceId: string,
  cropBox?: FaceBox | null,
): Promise<boolean> {
  const facesStore = getFacesStore();
  const face = facesStore.get(faceId);
  if (!face) return false;

  const source = await resolvePersonAvatarPhotoSource(face.photoId);
  if (!source) return false;

  const resolvedCrop =
    cropBox === undefined
      ? (getPeopleStore().get(personId)?.avatarCropBox ?? null)
      : cropBox;
  const saved = await writePersonAvatarCrop(
    personAvatarPath(personId),
    source.sourcePath,
    face.box,
    source.photoId,
    resolvedCrop,
  );
  if (saved) invalidatePersonAvatarCache(personId);
  return saved;
}

export function persistPersonAvatarFromRepresentativeFace(personId: string, faceId: string): boolean {
  const embeddingSaved = copyAvatarEmbeddingFromFace(personId, faceId);
  void generatePersonAvatar(personId, faceId).catch(() => undefined);
  return embeddingSaved || hasPersonAvatar(personId);
}

/** Save avatars for every person who uses one of these faces as their thumbnail. */
export function preservePersonAvatarsForFaces(faceIds: Iterable<string>): void {
  const faceIdSet = new Set(faceIds);
  if (faceIdSet.size === 0) return;

  for (const person of getPeopleStore().getAll()) {
    const repFaceId = person.representativeFaceId;
    if (!repFaceId || !faceIdSet.has(repFaceId)) continue;
    persistPersonAvatarFromRepresentativeFace(person.id, repFaceId);
  }
}

export async function regenerateAllPersonAvatars(): Promise<number> {
  let regenerated = 0;
  for (const person of getPeopleStore().getAll()) {
    if (person.isPlaceholder || !person.representativeFaceId) continue;
    const face = getFacesStore().get(person.representativeFaceId);
    if (!face) continue;
    if (await generatePersonAvatar(person.id, person.representativeFaceId, person.avatarCropBox)) {
      regenerated++;
    }
  }
  return regenerated;
}

export function deletePersonAvatar(personId: string): void {
  try {
    fs.unlinkSync(personAvatarPath(personId));
  } catch {}
  invalidatePersonAvatarCache(personId);
  const person = getPeopleStore().get(personId);
  if (person?.avatarEmbedding?.length) {
    getPeopleStore().update(personId, {
      avatarEmbedding: [],
      avatarEmbeddingVersion: undefined,
    });
  }
}

export function copyPersonAvatar(fromPersonId: string, toPersonId: string): boolean {
  const source = personAvatarPath(fromPersonId);
  if (!isValidAvatarFile(source)) return false;
  const dest = personAvatarPath(toPersonId);
  const tmp = `${dest}.tmp-${process.pid}`;
  try {
    fs.copyFileSync(source, tmp);
    fs.renameSync(tmp, dest);
    invalidatePersonAvatarCache(toPersonId);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return false;
  }
}

export function validateAvatarCropBoxForFace(
  faceId: string,
  cropBox: FaceBox,
  photoWidth: number,
  photoHeight: number,
): boolean {
  const face = getFacesStore().get(faceId);
  if (!face) return false;
  return isValidAvatarCropBox(cropBox, photoWidth, photoHeight);
}
