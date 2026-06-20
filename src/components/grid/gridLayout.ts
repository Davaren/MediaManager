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

/** Precomputed section block for O(log n) row/flat-index lookups when group-by is active. */
export interface SectionLayoutChunk {
  flatOffset: number;
  size: number;
  title: string;
  firstLayoutRow: number;
  layoutRowCount: number;
  photoRowCount: number;
  yHeader: number;
}

export interface GridLayoutModel {
  contentHeight: number;
  scrubberMarkers: ScrubberMarker[];
  layoutRowCount: number;
  sectionChunks: SectionLayoutChunk[];
}

function sectionSize(boundaries: SectionBoundary[], sectionIndex: number, total: number): number {
  const start = boundaries[sectionIndex]?.flatOffset ?? 0;
  const next = boundaries[sectionIndex + 1]?.flatOffset ?? total;
  return next - start;
}

function usesSectionHeaders(params: GridLayoutParams): boolean {
  return params.sectionBoundaries.length > 0 && params.showHeaders;
}

export function buildSectionLayoutChunks(params: GridLayoutParams): SectionLayoutChunk[] {
  if (!usesSectionHeaders(params)) return [];

  const chunks: SectionLayoutChunk[] = [];
  let y = PADDING + params.detailsHeaderHeight;
  let layoutRow = 0;

  for (let si = 0; si < params.sectionBoundaries.length; si++) {
    const boundary = params.sectionBoundaries[si]!;
    const size = sectionSize(params.sectionBoundaries, si, params.totalCount);
    if (size <= 0) continue;

    const photoRowCount = Math.ceil(size / params.columns);
    const layoutRowCount = 1 + photoRowCount;
    chunks.push({
      flatOffset: boundary.flatOffset,
      size,
      title: boundary.title,
      firstLayoutRow: layoutRow,
      layoutRowCount,
      photoRowCount,
      yHeader: y,
    });

    layoutRow += layoutRowCount;
    y += SECTION_HEADER_HEIGHT + photoRowCount * (params.rowHeight + params.gap) + SECTION_GAP;
  }

  return chunks;
}

function findChunkForLayoutRow(
  chunks: SectionLayoutChunk[],
  rowIndex: number,
): SectionLayoutChunk | null {
  if (chunks.length === 0 || rowIndex < 0) return null;

  let lo = 0;
  let hi = chunks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const chunk = chunks[mid]!;
    const endRow = chunk.firstLayoutRow + chunk.layoutRowCount;
    if (rowIndex < chunk.firstLayoutRow) {
      hi = mid - 1;
    } else if (rowIndex >= endRow) {
      lo = mid + 1;
    } else {
      return chunk;
    }
  }
  return null;
}

function findChunkForFlatIndex(
  chunks: SectionLayoutChunk[],
  flatIndex: number,
): SectionLayoutChunk | null {
  if (chunks.length === 0) return null;

  let lo = 0;
  let hi = chunks.length - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const chunk = chunks[mid]!;
    const sectionEnd = chunk.flatOffset + chunk.size;
    if (flatIndex < chunk.flatOffset) {
      hi = mid - 1;
    } else if (flatIndex >= sectionEnd) {
      lo = mid + 1;
    } else {
      return chunk;
    }
  }
  return null;
}

function layoutRowGeometryFromChunk(
  rowIndex: number,
  params: GridLayoutParams,
  chunk: SectionLayoutChunk,
): { y: number; height: number; row: GridLayoutRow } {
  const offsetInSection = rowIndex - chunk.firstLayoutRow;
  if (offsetInSection === 0) {
    return {
      y: chunk.yHeader,
      height: SECTION_HEADER_HEIGHT,
      row: { type: 'header', title: chunk.title, count: chunk.size, y: chunk.yHeader },
    };
  }

  const photoRow = offsetInSection - 1;
  const flatStart = chunk.flatOffset + photoRow * params.columns;
  const count = Math.min(params.columns, chunk.size - photoRow * params.columns);
  const y = chunk.yHeader + SECTION_HEADER_HEIGHT + photoRow * (params.rowHeight + params.gap);
  return {
    y,
    height: params.rowHeight,
    row: { type: 'photos', flatStart, count, y },
  };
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

  const chunks = buildSectionLayoutChunks(params);
  if (chunks.length === 0) {
    return Math.max(PADDING * 2 + detailsHeaderHeight, viewportHeight);
  }
  const last = chunks[chunks.length - 1]!;
  const y =
    last.yHeader +
    SECTION_HEADER_HEIGHT +
    last.photoRowCount * (rowHeight + gap) +
    SECTION_GAP -
    gap +
    PADDING;
  return Math.max(y, viewportHeight);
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

  for (const chunk of buildSectionLayoutChunks(params)) {
    markers.push({ y: chunk.yHeader, label: chunk.title });
  }
  return markers;
}

export function countLayoutRows(params: GridLayoutParams, chunks?: SectionLayoutChunk[]): number {
  if (params.totalCount === 0) return 0;
  if (!usesSectionHeaders(params)) {
    return Math.ceil(params.totalCount / params.columns);
  }
  const resolved = chunks ?? buildSectionLayoutChunks(params);
  let count = 0;
  for (const chunk of resolved) count += chunk.layoutRowCount;
  return count;
}

export function layoutRowGeometry(
  rowIndex: number,
  params: GridLayoutParams,
  chunks?: SectionLayoutChunk[],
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

  const resolved = chunks ?? buildSectionLayoutChunks(params);
  const chunk = findChunkForLayoutRow(resolved, rowIndex);
  if (!chunk) return null;
  return layoutRowGeometryFromChunk(rowIndex, params, chunk);
}

export function buildGridLayoutModel(params: GridLayoutParams): GridLayoutModel {
  const sectionChunks = buildSectionLayoutChunks(params);
  return {
    contentHeight: computeGridContentHeight(params),
    scrubberMarkers: buildScrubberMarkers(params),
    layoutRowCount: countLayoutRows(params, sectionChunks),
    sectionChunks,
  };
}

export function findYForFlatIndex(
  params: GridLayoutParams,
  flatIndex: number,
  chunks?: SectionLayoutChunk[],
): number | null {
  if (flatIndex < 0 || flatIndex >= params.totalCount) return null;

  if (!usesSectionHeaders(params)) {
    const rowIndex = Math.floor(flatIndex / params.columns);
    const geo = layoutRowGeometry(rowIndex, params);
    return geo?.y ?? null;
  }

  const resolved = chunks ?? buildSectionLayoutChunks(params);
  const chunk = findChunkForFlatIndex(resolved, flatIndex);
  if (!chunk) return null;

  const offsetInSection = flatIndex - chunk.flatOffset;
  const photoRow = Math.floor(offsetInSection / params.columns);
  return chunk.yHeader + SECTION_HEADER_HEIGHT + photoRow * (params.rowHeight + params.gap);
}

export function findFlatIndexAtScrollTop(
  params: GridLayoutParams,
  scrollTop: number,
  chunks?: SectionLayoutChunk[],
): number {
  const resolved = chunks ?? buildSectionLayoutChunks(params);
  const rowCount = countLayoutRows(params, resolved);
  if (rowCount === 0) return 0;

  const threshold = scrollTop + 24;

  if (!usesSectionHeaders(params)) {
    const contentTop = PADDING + params.detailsHeaderHeight;
    if (threshold < contentTop) return 0;
    const rowStride = params.rowHeight + params.gap;
    const rowIndex = Math.floor((threshold - contentTop) / rowStride);
    const photoRows = Math.ceil(params.totalCount / params.columns);
    const clampedRow = Math.min(Math.max(0, rowIndex), photoRows - 1);
    return clampedRow * params.columns;
  }

  let lo = 0;
  let hi = rowCount - 1;
  let lastWithin = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const geo = layoutRowGeometry(mid, params, resolved);
    if (!geo) {
      hi = mid - 1;
      continue;
    }
    if (geo.y <= threshold) {
      lastWithin = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  if (lastWithin < 0) return 0;

  for (let i = lastWithin; i >= 0; i--) {
    const geo = layoutRowGeometry(i, params, resolved);
    if (geo?.row.type === 'photos') return geo.row.flatStart;
  }
  return 0;
}

/** Linear scan used in tests to validate findFlatIndexAtScrollTop. */
export function findFlatIndexAtScrollTopBrute(params: GridLayoutParams, scrollTop: number): number {
  const model = buildGridLayoutModel(params);
  const rowCount = model.layoutRowCount;
  if (rowCount === 0) return 0;

  let best = 0;
  for (let rowIndex = 0; rowIndex < rowCount; rowIndex++) {
    const geo = layoutRowGeometry(rowIndex, params, model.sectionChunks);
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
  chunks?: SectionLayoutChunk[],
): { first: number; last: number } {
  const resolved = chunks ?? buildSectionLayoutChunks(params);
  const rowCount = countLayoutRows(params, resolved);
  if (rowCount === 0) return { first: 0, last: 0 };

  let first = 0;
  let lo = 0;
  let hi = rowCount - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const geo = layoutRowGeometry(mid, params, resolved);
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
    const geo = layoutRowGeometry(mid, params, resolved);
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

export { PADDING, SECTION_HEADER_HEIGHT };
