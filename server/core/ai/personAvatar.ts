import * as fs from 'fs';
import * as path from 'path';
import { faceCropPath } from './faceCrop';
import { copyAvatarEmbeddingFromFace } from './personAvatarEmbedding';
import { getPeopleStore } from './peopleStore';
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

/** Copy an existing face crop into the person's persistent avatar slot. */
export function persistPersonAvatarFromFaceCrop(personId: string, faceId: string): boolean {
  const source = faceCropPath(faceId);
  if (!isValidAvatarFile(source)) return false;

  const dest = personAvatarPath(personId);
  const tmp = `${dest}.tmp-${process.pid}`;
  try {
    fs.copyFileSync(source, tmp);
    fs.renameSync(tmp, dest);
    invalidatePersonAvatarCache(personId);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return false;
  }
}

export function persistPersonAvatarFromRepresentativeFace(personId: string, faceId: string): boolean {
  const imageSaved = persistPersonAvatarFromFaceCrop(personId, faceId);
  const embeddingSaved = copyAvatarEmbeddingFromFace(personId, faceId);
  return imageSaved || embeddingSaved;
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
