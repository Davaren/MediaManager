import type { PhotoSection, PhotoSummary, PhotosQueryOptions } from '../../shared/types';
import type { NsfwResolvedPhotosQueryOptions } from '../../shared/nsfwQueryPolicy';
import { collectDateSearchFields } from '../../shared/dateSearchFields';
import { photoDateInRange } from '../../shared/dateRangeQuery';
import { recordSortDateMs } from '../../shared/recordSortDate';
import { applyPhotoAiFilters } from '../../shared/photoAiFilters';
import { PhotoSearchIndex } from '../../shared/searchIndex';
import { computeSectionBoundaries } from '../../shared/sectionLayout';
import { queryPhotos } from '../../shared/photosQuery';

export type { PhotosQueryOptions };

function collectMobileSearchFields(photo: PhotoSummary): string[] {
  const parts: string[] = [];
  if (photo.name) parts.push(photo.name);
  if (photo.metadata?.caption) parts.push(photo.metadata.caption);
  if (photo.metadata?.notes) parts.push(photo.metadata.notes);
  for (const tag of photo.metadata?.tags ?? []) parts.push(tag);
  for (const name of photo.analysis?.personNames ?? []) parts.push(name);
  for (const tag of photo.analysis?.sceneTags ?? []) parts.push(tag);
  parts.push(
    ...collectDateSearchFields(
      recordSortDateMs(photo),
    ),
  );
  return parts.map((p) => p.toLowerCase());
}

function filterBySearch(photos: PhotoSummary[], search?: string): PhotoSummary[] {
  if (!search?.trim()) return photos;
  const index = new PhotoSearchIndex();
  for (const photo of photos) {
    index.indexPhoto(photo.id, collectMobileSearchFields(photo));
  }
  const allowed = index.search(
    photos.map((p) => p.id),
    search,
  );
  return photos.filter((p) => allowed.has(p.id));
}

export function queryMobilePhotos(
  all: PhotoSummary[],
  options: Pick<
    NsfwResolvedPhotosQueryOptions,
    | 'locationIds'
    | 'kind'
    | 'sort'
    | 'groupBy'
    | 'photoIds'
    | 'backupSource'
    | 'search'
    | 'tags'
    | 'personIds'
    | 'personMatch'
    | 'excludePersonIds'
    | 'hasFaces'
    | 'nsfwOnly'
    | 'dateFromMs'
    | 'dateToMs'
  >,
): PhotoSection[] {
  let filtered = all;
  if (options.search?.trim()) {
    filtered = filterBySearch(filtered, options.search);
  }
  if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
    filtered = filtered.filter((p) =>
      photoDateInRange(recordSortDateMs(p), options),
    );
  }
  filtered = applyPhotoAiFilters(filtered, options);
  const result = queryPhotos(filtered, options);
  if (Array.isArray(result) && result.length > 0 && 'photos' in result[0]!) {
    return result as PhotoSection[];
  }
  const photos = result as PhotoSummary[];
  if (photos.length === 0) return [];
  return [{ title: options.groupBy === 'none' ? '' : 'All photos', photos }];
}

export function mobilePhotosSnapshot(
  all: PhotoSummary[],
  options: PhotosQueryOptions,
): { sortedIds: string[]; total: number; sectionBoundaries: ReturnType<typeof computeSectionBoundaries> } {
  const sections = queryMobilePhotos(all, options);
  const flat = sections.flatMap((s) => s.photos);
  const groupBy = options.groupBy ?? 'none';
  return {
    sortedIds: flat.map((p) => p.id),
    total: flat.length,
    sectionBoundaries: computeSectionBoundaries(flat, groupBy),
  };
}
