import type { FaceRecord } from '../../../src/shared/types';
import { initLibraryStore, resetLibraryInitForTests } from '../library/init';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { FacesStoreSqlite } from '../library/facesStoreSqlite';
import type { ReviewFacesLoadOptions } from './reviewFacesLoad';

export type FacesStore = FacesStoreSqlite;

export type { ReviewFacesLoadOptions } from './reviewFacesLoad';
export { reviewFacesLoadOptions } from './reviewFacesLoad';

let shared: FacesStoreSqlite | null = null;

export function getFacesStore(): FacesStoreSqlite {
  initLibraryStore();
  if (!shared) shared = new FacesStoreSqlite();
  return shared;
}

export function countReviewEligibleFacesForScope(
  locationIds: string[],
  _options: ReviewFacesLoadOptions,
): number {
  return getFacesStore().countReviewEligibleFaces(locationIds);
}

export function loadReviewEligibleFacesForScope(
  locationIds: string[],
  options: ReviewFacesLoadOptions,
): FaceRecord[] {
  return getFacesStore().getReviewEligibleFaces(locationIds, options);
}

export function loadAssignedFaces(): FaceRecord[] {
  return getFacesStore().getAssignedFaces();
}

export function loadAssignedFacesForScope(
  locationIds: string[],
  embeddingVersion?: number,
): FaceRecord[] {
  return getFacesStore().getAssignedFacesForLocations(locationIds, embeddingVersion);
}

export function batchGetFacesForReview(faceIds: string[]): Map<string, FaceRecord> {
  return getFacesStore().batchGetFacesForReview(faceIds);
}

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
