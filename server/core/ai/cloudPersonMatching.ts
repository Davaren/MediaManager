import type { AiSettings, CloudFaceProvider, FaceRecord, Person } from '../../../src/shared/types';
import { CLOUD_FACE_EMBEDDING_VERSION } from '../../../src/shared/types';
import { getPeopleStore } from './peopleStore';

export function isCloudFace(face: FaceRecord): boolean {
  return (face.embeddingVersion ?? 0) === CLOUD_FACE_EMBEDDING_VERSION;
}

export function findCloudPersonMatch(
  externalFaceId: string,
  provider: CloudFaceProvider,
): Person | undefined {
  const people = getPeopleStore().getAll();
  return people.find((p) => p.externalProvider === provider && p.externalPersonId === externalFaceId);
}

export function linkFaceToPerson(
  face: FaceRecord,
  person: Person,
  provider: CloudFaceProvider,
): Person {
  const peopleStore = getPeopleStore();
  if (!person.externalPersonId && face.externalFaceId) {
    return peopleStore.update(person.id, {
      externalPersonId: face.externalFaceId,
      externalProvider: provider,
    });
  }
  return person;
}

export function resolveCloudPersonId(
  face: FaceRecord,
  _ai: AiSettings,
): string | undefined {
  if (!isCloudFace(face) || !face.externalFaceId || !face.externalProvider) return undefined;
  const match = findCloudPersonMatch(face.externalFaceId, face.externalProvider);
  return match?.id;
}
