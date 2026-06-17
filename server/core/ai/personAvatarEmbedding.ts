import type { AiSettings, FaceRecord, Person } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { getExpectedEmbeddingVersion } from './aiSettingsMigration';
import { embedFaceRegion } from './faceAnalysis';
import { getFacesStore } from './facesStore';
import { hasPersonAvatar, personAvatarPath } from './personAvatar';
import { getPeopleStore } from './peopleStore';

const AVATAR_FACE_BOX = { x: 0, y: 0, w: 1, h: 1 };

export function avatarFaceId(personId: string): string {
  return `avatar:${personId}`;
}

export function avatarPhotoId(personId: string): string {
  return `person-avatar:${personId}`;
}

export function copyAvatarEmbeddingFromFace(personId: string, faceId: string): boolean {
  const face = getFacesStore().get(faceId);
  if (!face?.embedding?.length) return false;

  getPeopleStore().update(personId, {
    avatarEmbedding: [...face.embedding],
    avatarEmbeddingVersion: face.embeddingVersion ?? CURRENT_EMBEDDING_VERSION,
  });
  return true;
}

function personNeedsAvatarEmbeddingSync(person: Person, expectedVersion: number): boolean {
  if (!hasPersonAvatar(person.id)) return false;
  const embedding = person.avatarEmbedding;
  if (!embedding?.length) return true;
  const version = person.avatarEmbeddingVersion ?? CURRENT_EMBEDDING_VERSION;
  return version !== expectedVersion;
}

export async function syncPersonAvatarEmbedding(
  personId: string,
  ai: AiSettings,
): Promise<boolean> {
  if (ai.faceTier === 'cloud') return false;

  const peopleStore = getPeopleStore();
  const person = peopleStore.get(personId);
  if (!person || person.isPlaceholder) return false;

  const expectedVersion = getExpectedEmbeddingVersion(ai);
  if (!personNeedsAvatarEmbeddingSync(person, expectedVersion)) return false;

  const repFaceId = person.representativeFaceId;
  if (repFaceId && copyAvatarEmbeddingFromFace(personId, repFaceId)) {
    return true;
  }

  if (!hasPersonAvatar(personId)) return false;

  const { embedding, embeddingVersion } = await embedFaceRegion(
    personAvatarPath(personId),
    avatarPhotoId(personId),
    AVATAR_FACE_BOX,
    ai,
  );
  if (!embedding.length) return false;

  peopleStore.update(personId, {
    avatarEmbedding: embedding,
    avatarEmbeddingVersion: embeddingVersion,
  });
  return true;
}

export async function syncAllPersonAvatarEmbeddings(ai: AiSettings): Promise<number> {
  if (ai.faceTier === 'cloud') return 0;

  const expectedVersion = getExpectedEmbeddingVersion(ai);
  const peopleStore = getPeopleStore();
  let synced = 0;

  for (const person of peopleStore.getAll()) {
    if (person.isPlaceholder) continue;
    if (!personNeedsAvatarEmbeddingSync(person, expectedVersion)) continue;
    if (await syncPersonAvatarEmbedding(person.id, ai)) synced++;
  }

  return synced;
}

export function syntheticAvatarFace(
  person: Person,
  forEmbeddingVersion?: number,
): FaceRecord | null {
  if (person.isPlaceholder) return null;
  const embedding = person.avatarEmbedding;
  if (!embedding?.length) return null;

  const version = person.avatarEmbeddingVersion ?? CURRENT_EMBEDDING_VERSION;
  if (forEmbeddingVersion !== undefined && version !== forEmbeddingVersion) {
    return null;
  }

  return {
    id: avatarFaceId(person.id),
    photoId: avatarPhotoId(person.id),
    personId: person.id,
    box: AVATAR_FACE_BOX,
    embedding,
    confidence: 1,
    embeddingVersion: version,
  };
}
