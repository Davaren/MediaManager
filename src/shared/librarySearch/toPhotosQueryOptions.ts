import type { PhotosQueryOptions } from '../types';
import type { LibrarySearchState } from './librarySearchState';

export function toPhotosQueryOptions(
  state: LibrarySearchState,
  locationIds?: string[],
): PhotosQueryOptions {
  const options: PhotosQueryOptions = {
    sort: state.sort ?? 'date-desc',
  };

  if (state.search?.trim()) options.search = state.search.trim();
  if (state.captionSearch?.trim()) options.captionSearch = state.captionSearch.trim();
  if (state.captionTagOr) options.captionTagOr = true;
  if (state.personIds?.length) {
    options.personIds = state.personIds;
    options.personMatch = state.personMatch ?? (state.personIds.length > 1 ? 'all' : undefined);
  }
  if (state.excludePersonIds?.length) options.excludePersonIds = state.excludePersonIds;
  if (state.mappedPeopleCount !== undefined) options.mappedPeopleCount = state.mappedPeopleCount;
  if (state.minRating !== undefined) options.minRating = state.minRating;
  if (state.maxRating !== undefined) options.maxRating = state.maxRating;
  if (state.tags?.length) {
    options.tags = [...state.tags];
    if (state.tagMatch) options.tagMatch = state.tagMatch;
  }
  if (state.hasFaces) options.hasFaces = true;
  if (state.hideNsfw) options.hideNsfw = true;
  if (state.nsfwOnly) options.nsfwOnly = true;
  if (state.kind && state.kind !== 'all') options.kind = state.kind;
  if (state.backupSource && state.backupSource !== 'all') options.backupSource = state.backupSource;
  if (state.dateFromMs !== undefined) options.dateFromMs = state.dateFromMs;
  if (state.dateToMs !== undefined) options.dateToMs = state.dateToMs;
  if (state.placeIds?.length) options.placeIds = [...state.placeIds];
  if (state.placeSearch?.trim()) options.placeSearch = state.placeSearch.trim();
  if (state.hasGeo !== undefined) options.hasGeo = state.hasGeo;
  if (state.geoBounds) options.geoBounds = state.geoBounds;
  if (state.groupBy && state.groupBy !== 'none') options.groupBy = state.groupBy;
  if (state.resultLimit) {
    options.limit = Math.min(200, state.resultLimit);
    options.offset = 0;
    if (state.recencyIntent && !state.sort) options.sort = 'date-desc';
  }
  if (state.offset !== undefined) options.offset = state.offset;

  const locs = state.locationIds?.length ? state.locationIds : locationIds;
  if (locs?.length) options.locationIds = locs;

  return options;
}
