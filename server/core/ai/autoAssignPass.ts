import type { FaceRecord } from '../../../src/shared/types';
import {
  findBestPersonMatchWithMargin,
  type MatchOptions,
  type PersonProfile,
} from './personMatching';

const PROGRESS_INTERVAL = 50;

export type AutoAssignMatchProgressCallback = (
  done: number,
  total: number,
) => void | Promise<void>;

function matchEligibleFace(
  face: FaceRecord,
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  profileCache: Map<number, PersonProfile[]>,
  byPerson: Map<string, string[]>,
): void {
  if (face.embedding.length === 0) return;

  let profiles = profileCache.get(face.embedding.length);
  if (!profiles) {
    profiles = buildProfiles(face.embedding.length);
    profileCache.set(face.embedding.length, profiles);
  }
  if (profiles.length === 0) return;

  const match = findBestPersonMatchWithMargin(face.embedding, profiles, matchOptions);
  if (!match) return;

  const existing = byPerson.get(match.personId) ?? [];
  existing.push(face.id);
  byPerson.set(match.personId, existing);
}

function collectAutoAssignMatchesSync(
  faces: FaceRecord[],
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  isEligible: (face: FaceRecord) => boolean,
): Map<string, string[]> {
  const byPerson = new Map<string, string[]>();
  const profileCache = new Map<number, PersonProfile[]>();

  for (const face of faces) {
    if (!isEligible(face) || face.embedding.length === 0) continue;
    matchEligibleFace(face, buildProfiles, matchOptions, profileCache, byPerson);
  }

  return byPerson;
}

async function collectAutoAssignMatchesAsync(
  faces: FaceRecord[],
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  isEligible: (face: FaceRecord) => boolean,
  onProgress: AutoAssignMatchProgressCallback,
): Promise<Map<string, string[]>> {
  const byPerson = new Map<string, string[]>();
  const profileCache = new Map<number, PersonProfile[]>();
  const total = faces.filter(isEligible).length;
  let done = 0;

  await onProgress(0, total);

  for (const face of faces) {
    if (!isEligible(face)) continue;
    done++;

    if (face.embedding.length > 0) {
      matchEligibleFace(face, buildProfiles, matchOptions, profileCache, byPerson);
    }

    if (done % PROGRESS_INTERVAL === 0 || done === total) {
      await onProgress(done, total);
      await new Promise<void>((resolve) => setImmediate(resolve));
    }
  }

  return byPerson;
}

export function collectAutoAssignMatches(
  faces: FaceRecord[],
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  isEligible: (face: FaceRecord) => boolean,
): Map<string, string[]>;
export function collectAutoAssignMatches(
  faces: FaceRecord[],
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  isEligible: (face: FaceRecord) => boolean,
  onProgress: AutoAssignMatchProgressCallback,
): Promise<Map<string, string[]>>;
export function collectAutoAssignMatches(
  faces: FaceRecord[],
  buildProfiles: (embeddingLength: number) => PersonProfile[],
  matchOptions: MatchOptions,
  isEligible: (face: FaceRecord) => boolean,
  onProgress?: AutoAssignMatchProgressCallback,
): Map<string, string[]> | Promise<Map<string, string[]>> {
  if (onProgress) {
    return collectAutoAssignMatchesAsync(
      faces,
      buildProfiles,
      matchOptions,
      isEligible,
      onProgress,
    );
  }
  return collectAutoAssignMatchesSync(faces, buildProfiles, matchOptions, isEligible);
}
