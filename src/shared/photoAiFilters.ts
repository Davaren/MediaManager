import type { PhotoSummary } from './types';
import type { NsfwResolvedPhotosQueryOptions } from './nsfwQueryPolicy';
import { applyStructuredFilters, type StructuredFilterDeps } from './query/applyStructuredFilters';

export type PhotoAiFilterDeps = StructuredFilterDeps;

export function applyPhotoAiFilters(
  photos: PhotoSummary[],
  options: Pick<
    NsfwResolvedPhotosQueryOptions,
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
