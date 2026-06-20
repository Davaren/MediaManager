import type { PhotosQueryOptions } from '../types';
import type { LibrarySearchState } from './librarySearchState';

export function fromPhotosQueryOptions(
  options: PhotosQueryOptions,
  rawInput?: string,
): LibrarySearchState {
  return {
    rawInput,
    parsedFromNl: false,
    search: options.search,
    captionSearch: options.captionSearch,
    captionTagOr: options.captionTagOr,
    personIds: options.personIds ? [...options.personIds] : undefined,
    personMatch: options.personMatch,
    excludePersonIds: options.excludePersonIds ? [...options.excludePersonIds] : undefined,
    mappedPeopleCount: options.mappedPeopleCount,
    minRating: options.minRating,
    maxRating: options.maxRating,
    tags: options.tags ? [...options.tags] : undefined,
    tagMatch: options.tagMatch,
    hasFaces: options.hasFaces,
    hideNsfw: options.hideNsfw,
    nsfwOnly: options.nsfwOnly,
    kind: options.kind ?? 'all',
    backupSource: options.backupSource ?? 'all',
    locationIds: options.locationIds ? [...options.locationIds] : undefined,
    placeIds: options.placeIds ? [...options.placeIds] : undefined,
    placeSearch: options.placeSearch,
    hasGeo: options.hasGeo,
    geoBounds: options.geoBounds,
    dateFromMs: options.dateFromMs,
    dateToMs: options.dateToMs,
    sort: options.sort ?? 'date-desc',
    groupBy: options.groupBy,
    resultLimit: options.limit,
    recencyIntent: options.limit !== undefined && options.sort === 'date-desc',
    offset: options.offset,
  };
}

export function mergeLibrarySearchState(
  base: LibrarySearchState,
  patch: Partial<LibrarySearchState>,
): LibrarySearchState {
  return { ...base, ...patch };
}
