import type { SectionBoundary } from '../../shared/types';
import type { ScrubberMarker } from '../ScrollScrubber';

const PADDING = 20;
const SECTION_HEADER_HEIGHT = 44;
const SECTION_GAP = 8;

export interface GridPhotoRow {
  type: 'photos';
  flatStart: number;
  count: number;
  y: number;
}

export interface GridHeaderRow {
  type: 'header';
  title: string;
  count: number;
  y: number;
}

export type GridLayoutRow = GridHeaderRow | GridPhotoRow;

export interface GridLayoutModel {
  rows: GridLayoutRow[];
  contentHeight: number;
  scrubberMarkers: ScrubberMarker[];
}

function sectionSize(boundaries: SectionBoundary[], sectionIndex: number, total: number): number {
  const start = boundaries[sectionIndex]?.flatOffset ?? 0;
  const next = boundaries[sectionIndex + 1]?.flatOffset ?? total;
  return next - start;
}

export function buildGridLayout(options: {
  totalCount: number;
  sectionBoundaries: SectionBoundary[];
  columns: number;
  rowHeight: number;
  gap: number;
  showHeaders: boolean;
  detailsHeaderHeight: number;
  viewportHeight: number;
}): GridLayoutModel {
  const {
    totalCount,
    sectionBoundaries,
    columns,
    rowHeight,
    gap,
    showHeaders,
    detailsHeaderHeight,
    viewportHeight,
  } = options;

  const rows: GridLayoutRow[] = [];
  const scrubberMarkers: ScrubberMarker[] = [];
  let y = PADDING + detailsHeaderHeight;

  if (totalCount === 0) {
    return {
      rows,
      contentHeight: Math.max(PADDING * 2 + detailsHeaderHeight, viewportHeight),
      scrubberMarkers,
    };
  }

  const hasSections = sectionBoundaries.length > 0;

  if (hasSections && showHeaders) {
    for (let si = 0; si < sectionBoundaries.length; si++) {
      const boundary = sectionBoundaries[si]!;
      const size = sectionSize(sectionBoundaries, si, totalCount);
      if (size <= 0) continue;
      rows.push({ type: 'header', title: boundary.title, count: size, y });
      scrubberMarkers.push({ y, label: boundary.title });
      y += SECTION_HEADER_HEIGHT;
      for (let offset = 0; offset < size; offset += columns) {
        const count = Math.min(columns, size - offset);
        rows.push({
          type: 'photos',
          flatStart: boundary.flatOffset + offset,
          count,
          y,
        });
        y += rowHeight + gap;
      }
      y += SECTION_GAP;
    }
  } else {
    for (let flatStart = 0; flatStart < totalCount; flatStart += columns) {
      const count = Math.min(columns, totalCount - flatStart);
      rows.push({ type: 'photos', flatStart, count, y });
      y += rowHeight + gap;
    }
    for (const boundary of sectionBoundaries) {
      scrubberMarkers.push({ y: 0, label: boundary.title });
    }
  }

  return {
    rows,
    contentHeight: Math.max(y - gap + PADDING, viewportHeight),
    scrubberMarkers,
  };
}

export function findYForFlatIndex(rows: GridLayoutRow[], flatIndex: number): number | null {
  for (const row of rows) {
    if (row.type !== 'photos') continue;
    if (flatIndex >= row.flatStart && flatIndex < row.flatStart + row.count) {
      return row.y;
    }
  }
  return null;
}

export function findFlatIndexAtScrollTop(rows: GridLayoutRow[], scrollTop: number): number {
  let best = 0;
  for (const row of rows) {
    if (row.type !== 'photos') continue;
    if (row.y <= scrollTop + 24) best = row.flatStart;
    else break;
  }
  return best;
}

export function findVisibleRowRange(
  rows: GridLayoutRow[],
  rangeTop: number,
  rangeBottom: number,
  photoRowHeight: number,
): { first: number; last: number } {
  if (rows.length === 0) return { first: 0, last: 0 };

  let first = 0;
  let lo = 0;
  let hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid]!;
    const h = row.type === 'header' ? SECTION_HEADER_HEIGHT : photoRowHeight;
    if (row.y + h >= rangeTop) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  let last = first;
  lo = first;
  hi = rows.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.y <= rangeBottom) {
      last = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { first, last };
}

export { PADDING, SECTION_HEADER_HEIGHT };
