import type { PhotoSection, PhotoSummary } from '../../shared/types';
import type { PhotosQueryOptions } from '../../shared/photosQuery';
import { queryPhotos } from '../../shared/photosQuery';

export type { PhotosQueryOptions };

export function queryMobilePhotos(
  all: PhotoSummary[],
  options: Pick<
    PhotosQueryOptions,
    'locationIds' | 'kind' | 'sort' | 'groupBy' | 'photoIds' | 'backupSource'
  >,
): PhotoSection[] {
  const result = queryPhotos(all, options);
  if (Array.isArray(result) && result.length > 0 && 'photos' in result[0]!) {
    return result as PhotoSection[];
  }
  const photos = result as PhotoSummary[];
  if (photos.length === 0) return [];
  return [{ title: options.groupBy === 'none' ? '' : 'All photos', photos }];
}
