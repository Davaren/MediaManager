import type { GroupBy, KindFilter, PhotoSection, PhotoSummary, PhotosQueryOptions } from './types';
import { photoDateInRange } from './dateRangeQuery';
import { recordSortDateMs } from './recordSortDate';
import { effectiveMediaKind } from './mediaKind';
import { isLivePhotoCompanionPhoto } from './livePhotoView';

export type { GroupBy, KindFilter, PhotosQueryOptions };

export function groupTitle(photo: PhotoSummary, groupBy: GroupBy): string {
  if (groupBy === 'type') return photo.ext.replace(/^\./, '').toUpperCase();
  if (groupBy === 'country') return photo.geo?.country ?? 'Unknown place';
  if (groupBy === 'city') {
    return photo.geo?.city ?? photo.geo?.displayName ?? photo.geo?.country ?? 'Unknown place';
  }
  const ms = recordSortDateMs(photo);
  if (ms === null) return 'Unknown date';
  const d = new Date(ms);
  if (groupBy === 'year') return String(d.getFullYear());
  if (groupBy === 'month') {
    return d.toLocaleString(undefined, { month: 'long', year: 'numeric' });
  }
  return d.toLocaleString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function queryPhotos(
  all: PhotoSummary[],
  options: Pick<
    PhotosQueryOptions,
    | 'locationIds'
    | 'kind'
    | 'sort'
    | 'groupBy'
    | 'photoIds'
    | 'backupSource'
    | 'hideLivePhotoCompanions'
    | 'dateFromMs'
    | 'dateToMs'
  >,
): PhotoSummary[] | PhotoSection[] {
  let filtered = all;
  if (options.hideLivePhotoCompanions !== false) {
    const resolve = (id: string) => all.find((p) => p.id === id);
    filtered = filtered.filter((p) => !isLivePhotoCompanionPhoto(p, resolve));
  }
  if (options.locationIds && options.locationIds.length > 0) {
    const scope = new Set(options.locationIds);
    filtered = filtered.filter((p) => scope.has(p.locationId));
  }
  if (options.kind && options.kind !== 'all') {
    filtered = filtered.filter((p) => effectiveMediaKind(p) === options.kind);
  }
  if (options.photoIds) {
    const idSet = new Set(options.photoIds);
    filtered = filtered.filter((p) => idSet.has(p.id));
  }
  if (options.backupSource && options.backupSource !== 'all') {
    filtered = filtered.filter((p) => p.backupSource === options.backupSource);
  }
  if (options.dateFromMs !== undefined || options.dateToMs !== undefined) {
    filtered = filtered.filter((p) =>
      photoDateInRange(recordSortDateMs(p), options),
    );
  }

  const sort = options.sort ?? 'date-desc';
  const sorted = [...filtered];
  const compareCaptureDesc = (a: PhotoSummary, b: PhotoSummary) => {
    const am = recordSortDateMs(a);
    const bm = recordSortDateMs(b);
    if (am === null && bm === null) return 0;
    if (am === null) return 1;
    if (bm === null) return -1;
    return bm - am;
  };
  const compareCaptureAsc = (a: PhotoSummary, b: PhotoSummary) => {
    const am = recordSortDateMs(a);
    const bm = recordSortDateMs(b);
    if (am === null && bm === null) return 0;
    if (am === null) return 1;
    if (bm === null) return -1;
    return am - bm;
  };
  if (sort === 'date-desc') sorted.sort(compareCaptureDesc);
  else if (sort === 'date-asc') sorted.sort(compareCaptureAsc);
  else sorted.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));

  const groupBy = options.groupBy ?? 'none';
  if (groupBy === 'none') return sorted;

  const byTitle = new Map<string, PhotoSummary[]>();
  for (const photo of sorted) {
    const title = groupTitle(photo, groupBy);
    const list = byTitle.get(title) ?? [];
    list.push(photo);
    byTitle.set(title, list);
  }
  return [...byTitle.entries()].map(([title, photos]) => ({ title, photos }));
}
