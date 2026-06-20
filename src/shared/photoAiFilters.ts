import type { PhotoSummary, PhotosQueryOptions } from './types';
import { applyStructuredFilters, type StructuredFilterDeps } from './query/applyStructuredFilters';

export type PhotoAiFilterDeps = StructuredFilterDeps;

export function applyPhotoAiFilters(
  photos: PhotoSummary[],
  options: Pick<
    PhotosQueryOptions,
    | 'personIds'
    | 'personMatch'
    | 'excludePersonIds'
    | 'tags'
    | 'tagMatch'
    | 'hasFaces'
    | 'hideNsfw'
    | 'nsfwOnly'
    | 'mappedPeopleCount'
    | 'minRating'
    | 'maxRating'
    | 'captionSearch'
    | 'captionTagOr'
  >,
  deps: PhotoAiFilterDeps = {},
): PhotoSummary[] {
  return applyStructuredFilters(photos, options, deps);
}
