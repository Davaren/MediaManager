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

export interface GridLayoutParams {
  totalCount: number;
  sectionBoundaries: SectionBoundary[];
  columns: number;
  rowHeight: number;
  gap: number;
  showHeaders: boolean;
  detailsHeaderHeight: number;
  viewportHeight: number;
}

export interface GridLayoutModel {
  contentHeight: number;
  scrubberMarkers: ScrubberMarker[];
  layoutRowCount: number;
}

function sectionSize(boundaries: SectionBoundary[], sectionIndex: number, total: number): number {
  const start = boundaries[sectionIndex]?.flatOffset ?? 0;
  const next = boundaries[sectionIndex + 1]?.flatOffset ?? total;
  return next - start;
}

function usesSectionHeaders(params: GridLayoutParams): boolean {
  return params.sectionBoundaries.length > 0 && params.showHeaders;
}

export function computeGridContentHeight(params: GridLayoutParams): number {
  const { totalCount, rowHeight, gap, detailsHeaderHeight, viewportHeight } = params;
  if (totalCount === 0) {
    return Math.max(PADDING * 2 + detailsHeaderHeight, viewportHeight);
  }

  if (!usesSectionHeaders(params)) {
    const photoRows = Math.ceil(totalCount / params.columns);
    const y = PADDING + detailsHeaderHeight + photoRows * (rowHeight + gap);
    return Math.max(y - gap + PADDING, viewportHeight);
  }

  let y = PADDING + detailsHeaderHeight;
  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const size = sectionSize(params.sectionBoundaries, si, totalCount);
    if (size <= 0) continue;
    y += SECTION_HEADER_HEIGHT;
    y += Math.ceil(size / params.columns) * (rowHeight + gap);
    y += SECTION_GAP;
  }
  return Math.max(y - SECTION_GAP - gap + PADDING, viewportHeight);
}

export function buildScrubberMarkers(params: GridLayoutParams): ScrubberMarker[] {
  const markers: ScrubberMarker[] = [];
  if (params.totalCount === 0) return markers;

  if (!usesSectionHeaders(params)) {
    for (const boundary of params.sectionBoundaries) {
      markers.push({ y: 0, label: boundary.title });
    }
    return markers;
  }

  let y = PADDING + params.detailsHeaderHeight;
  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const boundary = params.sectionBoundaries[si]!;
    const size = sectionSize(params.sectionBoundaries, si, params.totalCount);
    if (size <= 0) continue;
    markers.push({ y, label: boundary.title });
    y += SECTION_HEADER_HEIGHT;
    y += Math.ceil(size / params.columns) * (params.rowHeight + params.gap);
    y += SECTION_GAP;
  }
  return markers;
}

export function countLayoutRows(params: GridLayoutParams): number {
  if (params.totalCount === 0) return 0;
  if (!usesSectionHeaders(params)) {
    return Math.ceil(params.totalCount / params.columns);
  }
  let count = 0;
  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const size = sectionSize(params.sectionBoundaries, si, params.totalCount);
    if (size <= 0) continue;
    count += 1 + Math.ceil(size / params.columns);
  }
  return count;
}

export function layoutRowGeometry(
  rowIndex: number,
  params: GridLayoutParams,
): { y: number; height: number; row: GridLayoutRow } | null {
  if (rowIndex < 0) return null;

  if (!usesSectionHeaders(params)) {
    const photoRows = Math.ceil(params.totalCount / params.columns);
    if (rowIndex >= photoRows) return null;
    const flatStart = rowIndex * params.columns;
    const count = Math.min(params.columns, params.totalCount - flatStart);
    const y = PADDING + params.detailsHeaderHeight + rowIndex * (params.rowHeight + params.gap);
    return {
      y,
      height: params.rowHeight,
      row: { type: 'photos', flatStart, count, y },
    };
  }

  let cursor = 0;
  let y = PADDING + params.detailsHeaderHeight;
  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const boundary = params.sectionBoundaries[si]!;
    const size = sectionSize(params.sectionBoundaries, si, params.totalCount);
    if (size <= 0) continue;

    if (cursor === rowIndex) {
      return {
        y,
        height: SECTION_HEADER_HEIGHT,
        row: { type: 'header', title: boundary.title, count: size, y },
      };
    }
    cursor++;
    y += SECTION_HEADER_HEIGHT;

    const photoRows = Math.ceil(size / params.columns);
    for (let pr = 0; pr < photoRows; pr++) {
      if (cursor === rowIndex) {
        const flatStart = boundary.flatOffset + pr * params.columns;
        const count = Math.min(params.columns, size - pr * params.columns);
        return {
          y,
          height: params.rowHeight,
          row: { type: 'photos', flatStart, count, y },
        };
      }
      cursor++;
      y += params.rowHeight + params.gap;
    }
    y += SECTION_GAP;
  }
  return null;
}

export function buildGridLayoutModel(params: GridLayoutParams): GridLayoutModel {
  return {
    contentHeight: computeGridContentHeight(params),
    scrubberMarkers: buildScrubberMarkers(params),
    layoutRowCount: countLayoutRows(params),
  };
}

export function findYForFlatIndex(params: GridLayoutParams, flatIndex: number): number | null {
  if (flatIndex < 0 || flatIndex >= params.totalCount) return null;

  if (!usesSectionHeaders(params)) {
    const rowIndex = Math.floor(flatIndex / params.columns);
    const geo = layoutRowGeometry(rowIndex, params);
    return geo?.y ?? null;
  }

  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const boundary = params.sectionBoundaries[si]!;
    const size = sectionSize(params.sectionBoundaries, si, params.totalCount);
    if (size <= 0) continue;
    const sectionStart = boundary.flatOffset;
    const sectionEnd = sectionStart + size;
    if (flatIndex < sectionStart || flatIndex >= sectionEnd) continue;
    const offsetInSection = flatIndex - sectionStart;
    const photoRow = Math.floor(offsetInSection / params.columns);
    let y = PADDING + params.detailsHeaderHeight;
    for (let sj = 0; sj < si; sj++) {
      const sectionSizeCount = sectionSize(params.sectionBoundaries, sj, params.totalCount);
      if (sectionSizeCount <= 0) continue;
      y += SECTION_HEADER_HEIGHT;
      y += Math.ceil(sectionSizeCount / params.columns) * (params.rowHeight + params.gap);
      y += SECTION_GAP;
    }
    y += SECTION_HEADER_HEIGHT;
    return y + photoRow * (params.rowHeight + params.gap);
  }
  return null;
}

export function findFlatIndexAtScrollTop(params: GridLayoutParams, scrollTop: number): number {
  const rowCount = countLayoutRows(params);
  if (rowCount === 0) return 0;

  let best = 0;
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const geo = layoutRowGeometry(rowIndex, params);
    if (!geo || geo.row.type !== 'photos') continue;
    if (geo.y <= scrollTop + 24) best = geo.row.flatStart;
    else break;
  }
  return best;
}

export function findVisibleLayoutRowRange(
  params: GridLayoutParams,
  rangeTop: number,
  rangeBottom: number,
): { first: number; last: number } {
  const rowCount = countLayoutRows(params);
  if (rowCount === 0) return { first: 0, last: 0 };

  let first = 0;
  let lo = 0;
  let hi = rowCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const geo = layoutRowGeometry(mid, params);
    if (!geo) {
      hi = mid - 1;
      continue;
    }
    if (geo.y + geo.height >= rangeTop) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }

  let last = first;
  lo = first;
  hi = rowCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const geo = layoutRowGeometry(mid, params);
    if (!geo) {
      lo = mid + 1;
      continue;
    }
    if (geo.y <= rangeBottom) {
      last = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  return { first, last };
}

/** @deprecated Use buildGridLayoutModel + layout helpers for large libraries. */
export function buildGridLayout(options: GridLayoutParams): GridLayoutModel & { rows: GridLayoutRow[] } {
  const model = buildGridLayoutModel(options);
  const rows: GridLayoutRow[] = [];
  for (let i = 0; i < model.layoutRowCount; i++) {
    const geo = layoutRowGeometry(i, options);
    if (geo) rows.push(geo.row);
  }
  return { ...model, rows };
}

export { PADDING, SECTION_HEADER_HEIGHT };
