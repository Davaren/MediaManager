import { groupTitle } from './photosQuery';
import type { GroupBy, PhotoSection, PhotoSummary, PhotosQueryOptions } from './types';

/** Photos loaded per library view request. */
export const LIBRARY_PAGE_SIZE = 400;

export function paginatePhotoSummaries(
  photos: PhotoSummary[],
  options: Pick<PhotosQueryOptions, 'limit' | 'offset'>,
): { photos: PhotoSummary[]; total: number; hasMore: boolean } {
  const total = photos.length;
  const offset = options.offset ?? 0;
  const limit = options.limit;
  if (limit === undefined) {
    return { photos, total, hasMore: false };
  }
  const window = photos.slice(offset, offset + limit);
  return { photos: window, total, hasMore: offset + window.length < total };
}

export function mergePhotoSections(
  existing: PhotoSection[],
  incoming: PhotoSummary[],
  groupBy: GroupBy = 'none',
): PhotoSection[] {
  if (incoming.length === 0) return existing;
  if (groupBy === 'none') {
    const photos = [...existing.flatMap((s) => s.photos), ...incoming];
    return [{ title: '', photos }];
  }

  const sectionMap = new Map<string, PhotoSummary[]>();
  const order: string[] = [];
  for (const section of existing) {
    sectionMap.set(section.title, [...section.photos]);
    order.push(section.title);
  }
  for (const photo of incoming) {
    const title = groupTitle(photo, groupBy);
    if (!sectionMap.has(title)) {
      sectionMap.set(title, []);
      order.push(title);
    }
    sectionMap.get(title)!.push(photo);
  }
  return order.map((title) => ({ title, photos: sectionMap.get(title)! }));
}
