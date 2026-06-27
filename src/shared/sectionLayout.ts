import type { GroupBy, PhotoMetadata, PhotoSection, PhotoSummary, SectionBoundary } from './types';
import { groupTitle } from './photosQuery';
import { recordSortDateMs } from './recordSortDate';

export type { SectionBoundary };

/** Append boundaries while streaming sorted photos in flat-index order. */
export function appendSectionBoundariesFromBatch(
  boundaries: SectionBoundary[],
  photos: PhotoSummary[],
  flatOffset: number,
  groupBy: GroupBy,
): number {
  if (groupBy === 'none' || photos.length === 0) return flatOffset;

  let currentTitle =
    boundaries.length > 0 ? boundaries[boundaries.length - 1]!.title : null;

  for (let i = 0; i < photos.length; i++) {
    const title = groupTitle(photos[i]!, groupBy);
    if (title !== currentTitle) {
      boundaries.push({ flatOffset: flatOffset + i, title });
      currentTitle = title;
    }
  }

  return flatOffset + photos.length;
}

export function computeSectionBoundariesFromIdStream(
  batches: Iterable<PhotoSummary[]>,
  groupBy: GroupBy,
): SectionBoundary[] {
  if (groupBy === 'none') return [];
  const boundaries: SectionBoundary[] = [];
  let flatOffset = 0;
  for (const batch of batches) {
    flatOffset = appendSectionBoundariesFromBatch(boundaries, batch, flatOffset, groupBy);
  }
  return boundaries;
}

export function groupTitleFromRecord(
  record: { ext: string; mtimeMs: number; captureTakenMs?: number | null },
  metadata: PhotoMetadata | null | undefined,
  groupBy: GroupBy,
): string {
  if (groupBy === 'type') return record.ext.replace(/^\./, '').toUpperCase();
  const ms = recordSortDateMs({ ...record, metadata });
  if (ms === null) return 'Unknown date';
  const d = new Date(ms);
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
  T extends { ext: string; mtimeMs: number; captureTakenMs?: number | null },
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

export function boundaryTitleForIndex(
  boundaries: SectionBoundary[],
  flatIndex: number,
): string | undefined {
  if (boundaries.length === 0) return undefined;
  let lo = 0;
  let hi = boundaries.length - 1;
  let best = boundaries[0]!;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const boundary = boundaries[mid]!;
    if (boundary.flatOffset <= flatIndex) {
      best = boundary;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return best.title;
}
