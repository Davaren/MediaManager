import type { PhotoRecord } from '../../../src/shared/types';
import type { GeoBounds } from '../../../src/shared/types';
import type { getMetadataStore } from '../metadata';

export type PersonMatchMode = 'any' | 'all';
export type TagMatchMode = 'any' | 'all';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export interface QueryFilterIndex {
  revision: number;
  getPhotosForPersonFilter(personIds: string[], personMatch: PersonMatchMode): Set<string>;
  getPhotosForTags(tags: string[], tagMatch?: TagMatchMode): Set<string>;
  getPhotosWithAssignedPeopleCount(count: number): Set<string>;
  getPhotosInRatingRange(min?: number, max?: number): Set<string>;
  getPhotosForCaptionSearch(query: string): Set<string>;
  getPhotosWithFaces(): Set<string>;
  getPhotosInDateRange(dateFromMs?: number, dateToMs?: number): Set<string>;
  getPhotosWithGeo(hasGeo: boolean): Set<string>;
  getPhotosByPlaceIds(placeIds: string[]): Set<string>;
  getPhotosMatchingPlaceSearch(query: string): Set<string>;
  getPhotosInGeoBounds(bounds: GeoBounds): Set<string>;
  getDateTakenMs(photoId: string): number | undefined;
  indexPhoto(record: PhotoRecord, metadataStore: MetadataStore): void;
  removePhoto(photoId: string): void;
}

export interface QuerySearchIndex {
  revision: number;
  search(candidateIds: Iterable<string>, query: string): Set<string>;
}
