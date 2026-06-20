import type { PhotosQueryOptions } from './types';

/** Stable cache key for query options excluding paging. */
export function photosFilterKey(options: PhotosQueryOptions): string {
  const { limit: _limit, offset: _offset, ...rest } = options;
  const normalized = {
    ...rest,
    search: rest.search?.trim().toLowerCase() || undefined,
    captionSearch: rest.captionSearch?.trim().toLowerCase() || undefined,
    locationIds: rest.locationIds?.slice().sort(),
    photoIds: rest.photoIds?.slice().sort(),
    personIds: rest.personIds?.slice().sort(),
    personMatch: rest.personMatch,
    mappedPeopleCount: rest.mappedPeopleCount,
    minRating: rest.minRating,
    maxRating: rest.maxRating,
    tagMatch: rest.tagMatch,
    captionTagOr: rest.captionTagOr,
    tags: rest.tags?.map((t) => t.toLowerCase()).sort(),
    placeIds: rest.placeIds?.slice().sort(),
    placeSearch: rest.placeSearch?.trim().toLowerCase() || undefined,
    hasGeo: rest.hasGeo,
    geoBounds: rest.geoBounds,
    groupBy: rest.groupBy,
  };
  return JSON.stringify(normalized);
}
