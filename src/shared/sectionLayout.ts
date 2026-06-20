import type { GroupBy, PhotoMetadata, PhotoSection, PhotoSummary, SectionBoundary } from './types';
import { groupTitle } from './photosQuery';
import { resolveDateTakenMs } from './photoDate';

export type { SectionBoundary };

export function groupTitleFromRecord(
  record: { ext: string; mtimeMs: number; birthtimeMs?: number },
  metadata: PhotoMetadata | null | undefined,
  groupBy: GroupBy,
): string {
  if (groupBy === 'type') return record.ext.replace(/^\./, '').toUpperCase();
  const d = new Date(resolveDateTakenMs(record, metadata));
  if (groupBy === 'year') return String(d.getFullYear());
  if (groupBy === 'month') {
    return d.toLocaleString(undefined, { month: 'long', year: 'numeric' });
  }
  return d.toLocaleString(undefined, { month: 'long', day: 'numeric', year: 'numeric' });
}

export function computeSectionBoundaries(
  photos: PhotoSummary[],
  groupBy: GroupBy,
): SectionBoundary[] {
  if (groupBy === 'none' || photos.length === 0) return [];
  const boundaries: SectionBoundary[] = [];
  let currentTitle = groupTitle(photos[0]!, groupBy);
  boundaries.push({ flatOffset: 0, title: currentTitle });
  for (let i = 1; i < photos.length; i++) {
    const title = groupTitle(photos[i]!, groupBy);
    if (title !== currentTitle) {
      currentTitle = title;
      boundaries.push({ flatOffset: i, title });
    }
  }
  return boundaries;
}

export function computeSectionBoundariesFromRecords<
  T extends { ext: string; mtimeMs: number; birthtimeMs?: number },
>(
  sorted: T[],
  getMetadata: (record: T) => PhotoMetadata | null | undefined,
  groupBy: GroupBy,
): SectionBoundary[] {
  if (groupBy === 'none' || sorted.length === 0) return [];
  const boundaries: SectionBoundary[] = [];
  let currentTitle = groupTitleFromRecord(sorted[0]!, getMetadata(sorted[0]!), groupBy);
  boundaries.push({ flatOffset: 0, title: currentTitle });
  for (let i = 1; i < sorted.length; i++) {
    const title = groupTitleFromRecord(sorted[i]!, getMetadata(sorted[i]!), groupBy);
    if (title !== currentTitle) {
      currentTitle = title;
      boundaries.push({ flatOffset: i, title });
    }
  }
  return boundaries;
}

export function computeSectionBoundariesFromIds(
  sortedIds: string[],
  summaries: Map<string, PhotoSummary>,
  groupBy: GroupBy,
): SectionBoundary[] {
  const photos = sortedIds
    .map((id) => summaries.get(id))
    .filter((p): p is PhotoSummary => !!p);
  return computeSectionBoundaries(photos, groupBy);
}

export function sectionsForWindow(
  sortedIds: string[],
  summaries: Map<string, PhotoSummary>,
  boundaries: SectionBoundary[],
  offset: number,
  limit: number,
  groupBy: GroupBy,
): PhotoSection[] {
  const windowIds = sortedIds.slice(offset, offset + limit);
  if (windowIds.length === 0) return [];

  if (groupBy === 'none') {
    const photos = windowIds
      .map((id) => summaries.get(id))
      .filter((p): p is PhotoSummary => !!p);
    return [{ title: '', photos }];
  }

  const sections: PhotoSection[] = [];
  let current: PhotoSection | null = null;
  for (let i = 0; i < windowIds.length; i++) {
    const flatIndex = offset + i;
    const photo = summaries.get(windowIds[i]!);
    if (!photo) continue;
    const title = boundaryTitleAt(boundaries, flatIndex);
    if (!current || current.title !== title) {
      current = { title, photos: [] };
      sections.push(current);
    }
    current.photos.push(photo);
  }
  return sections;
}

function boundaryTitleAt(
  boundaries: SectionBoundary[],
  flatIndex: number,
): string {
  return boundaryTitleForIndex(boundaries, flatIndex);
}

export function boundaryTitleForIndex(
  boundaries: SectionBoundary[],
  flatIndex: number,
): string {
  if (boundaries.length === 0) return '';
  let lo = 0;
  let hi = boundaries.length - 1;
  let title = boundaries[0]!.title;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const boundary = boundaries[mid]!;
    if (boundary.flatOffset <= flatIndex) {
      title = boundary.title;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return title;
}
