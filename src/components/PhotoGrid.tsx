import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatDate, formatDuration } from '../format';
import { useLongPress } from '../hooks/useLongPress';
import { usePhotoCellTap } from '../hooks/usePhotoCellTap';
import { useViewport } from '../hooks/useViewport';
import { isGridCompactWidth } from '../platform/breakpoints';
import { effectiveMediaKind } from '../shared/mediaKind';
import { isRepairablePhoto } from '../shared/imageRepair';
import { resolveDateTakenMs } from '../shared/photoDate';
import { estimateGridContentHeight, LIBRARY_PAGE_SIZE } from '../shared/photoPagination';
import type { PhotoSection, PhotoSummary, SectionBoundary } from '../shared/types';
import { getViewConfig, type LibraryViewMode } from '../shared/viewMode';
import PhotoContextMenu, { type PhotoContextMenuState } from './PhotoContextMenu';
import ScrollScrubber, { type ScrubberMarker } from './ScrollScrubber';
import ThumbImage from './grid/ThumbImage';
import {
  buildGridLayoutModel,
  findFlatIndexAtScrollTop as gridFlatIndexAtScrollTop,
  findVisibleLayoutRowRange as gridVisibleLayoutRowRange,
  findYForFlatIndex as gridYForFlatIndex,
  layoutRowGeometry,
  type GridLayoutParams,
} from './grid/gridLayout';

const PADDING = 20;
const SECTION_HEADER_HEIGHT = 44;
const OVERSCAN_ROWS = 4;
const SCRUB_OVERSCAN_ROWS = 1;
const TILE_IMAGE_HEIGHT = 160;

interface Props {
  sections: PhotoSection[];
  sectionBoundaries?: SectionBoundary[];
  getPhotoAt?: (flatIndex: number) => PhotoSummary | undefined;
  viewMode: LibraryViewMode;
  selectedPhotoId?: string | null;
  selectedIds?: Set<string>;
  similarDistances?: Map<string, number>;
  onPreview: (photoId: string) => void;
  onEditMetadata?: (photoId: string) => void;
  onOpen: (photoId: string) => void;
  onSelect?: (
    photo: PhotoSummary,
    flatIndex: number,
    modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
  ) => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSendToFolder?: (photoIds: string[]) => void;
  onAiAnalyze?: (photoIds: string[]) => void;
  onRepair?: (photoId: string) => void;
  onStraighten?: (photoIds: string[]) => void;
  onDeleteSelected?: (photoIds: string[]) => void;
  onSlideshow?: (photoIds: string[], startAtId: string) => void;
  onViewInMessages?: (link: import('../shared/types').PhoneMessageLink) => void;
  onDownloadBackup?: (photoIds: string[]) => void;
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean;
  isDeletablePhoto?: (photo: PhotoSummary) => boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
  totalCount?: number;
  loadedCount?: number;
  onEnsureLoaded?: (flatIndex: number) => void | Promise<void>;
  onEnsureRange?: (start: number, end: number) => void | Promise<void>;
  onEvictOutside?: (anchor: number) => void;
  resetScrollKey?: number;
}

interface HeaderRow {
  type: 'header';
  title: string;
  count: number;
  y: number;
}

interface PhotoRow {
  type: 'photos';
  sectionIndex: number;
  startIndex: number;
  count: number;
  y: number;
}

type LayoutRow = HeaderRow | PhotoRow;

function rowHeightFor(row: LayoutRow, photoRowHeight: number): number {
  return row.type === 'header' ? SECTION_HEADER_HEIGHT : photoRowHeight;
}

/** Rows are sorted by y — binary search avoids scanning every row on each scroll frame. */
function findVisibleRowRange(
  rows: LayoutRow[],
  rangeTop: number,
  rangeBottom: number,
  photoRowHeight: number,
): { first: number; last: number } {
  if (rows.length === 0) return { first: 0, last: 0 };

  let lo = 0;
  let hi = rows.length - 1;
  let first = rows.length;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const row = rows[mid]!;
    if (row.y + rowHeightFor(row, photoRowHeight) >= rangeTop) {
      first = mid;
      hi = mid - 1;
    } else {
      lo = mid + 1;
    }
  }
  if (first >= rows.length) return { first: rows.length - 1, last: rows.length - 1 };

  lo = first;
  hi = rows.length - 1;
  let last = first;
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

function findYForFlatIndex(
  rows: LayoutRow[],
  sectionOffsets: number[],
  flatIndex: number,
): number | null {
  for (const row of rows) {
    if (row.type !== 'photos') continue;
    const baseFlat = sectionOffsets[row.sectionIndex]! + row.startIndex;
    if (flatIndex >= baseFlat && flatIndex < baseFlat + row.count) {
      return row.y;
    }
  }
  return null;
}

function findFlatIndexAtScrollTop(
  rows: LayoutRow[],
  sectionOffsets: number[],
  scrollTop: number,
): number {
  let best = 0;
  for (const row of rows) {
    if (row.type !== 'photos') continue;
    if (row.y <= scrollTop + 24) {
      best = sectionOffsets[row.sectionIndex]! + row.startIndex;
    } else {
      break;
    }
  }
  return best;
}

function photoTypeLabel(photo: PhotoSummary): string {
  return photo.ext.replace(/^\./, '').toUpperCase() || photo.kind.toUpperCase();
}

function mediaBadge(photo: PhotoSummary): React.ReactNode {
  const kind = effectiveMediaKind(photo);
  if (photo.isLivePhoto && kind === 'photo') {
    return <span className="live-photo-badge">LIVE</span>;
  }
  if (kind === 'video') {
    return (
      <span className="video-badge">
        ▶ {photo.durationMs !== undefined ? formatDuration(photo.durationMs) : ''}
      </span>
    );
  }
  if (kind === 'audio') {
    return (
      <span className="audio-badge">
        ♪ {photo.durationMs !== undefined ? formatDuration(photo.durationMs) : ''}
      </span>
    );
  }
  return null;
}

function photoDateLabel(photo: PhotoSummary): string {
  const ms = resolveDateTakenMs(photo, photo.metadata);
  return new Date(ms).toLocaleString(undefined, { month: 'long', year: 'numeric' });
}

function photoDimensions(photo: PhotoSummary): string {
  const kind = effectiveMediaKind(photo);
  if ((kind === 'video' || kind === 'audio') && photo.durationMs !== undefined) {
    return formatDuration(photo.durationMs);
  }
  if (photo.width && photo.height) return `${photo.width} × ${photo.height}`;
  return '—';
}


function PhotoGrid({
  sections,
  sectionBoundaries,
  getPhotoAt,
  viewMode,
  selectedPhotoId,
  selectedIds,
  similarDistances,
  onPreview,
  onEditMetadata,
  onOpen,
  onSelect,
  onEdit,
  onShowSimilar,
  onSendToFolder,
  onAiAnalyze,
  onRepair,
  onStraighten,
  onDeleteSelected,
  onSlideshow,
  onViewInMessages,
  onDownloadBackup,
  isDownloadablePhoto,
  isDeletablePhoto,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
  totalCount = 0,
  loadedCount = 0,
  onEnsureLoaded,
  onEnsureRange,
  onEvictOutside,
  resetScrollKey = 0,
}: Props) {
  const config = getViewConfig(viewMode);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const lastVisibleRowsRef = useRef({ first: -1, last: -1 });
  const rowsRef = useRef<LayoutRow[]>([]);
  const sectionOffsetsRef = useRef<number[]>([]);
  const layoutParamsRef = useRef<GridLayoutParams | null>(null);
  const pendingScrollIndexRef = useRef<number | null>(null);
  const lastScrubEstimatedTopRef = useRef(0);
  const scrubCommitGenRef = useRef(0);
  const [scrollTop, setScrollTop] = useState(0);
  const [visibleRowRange, setVisibleRowRange] = useState({ first: 0, last: 0 });
  const [scrubbing, setScrubbing] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [contextMenu, setContextMenu] = useState<PhotoContextMenuState | null>(null);
  const { touchPrimary } = useViewport();
  const { handleClick: handlePhotoCellTap, handleDoubleClick: handlePhotoCellDoubleTap, cancelPendingTap } =
    usePhotoCellTap(touchPrimary);
  const contextLongPressTargetRef = useRef<{ photo: PhotoSummary; flatIndex: number } | null>(null);
  const { longPressHandlers: photoLongPressHandlers } = useLongPress({
    onLongPress: () => {
      const target = contextLongPressTargetRef.current;
      if (target) openContextMenu(target.photo, target.flatIndex, true);
    },
    disabled: !touchPrimary,
  });
  const scheduleVisibleRangeUpdateRef = useRef<() => void>(() => {});
  const loadMoreRequestedRef = useRef(false);

  const scrollToSync = useCallback((top: number, silent = false) => {
    const el = viewportRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    el.scrollTop = clamped;
    scrollTopRef.current = clamped;
    lastVisibleRowsRef.current = { first: -1, last: -1 };
    if (!silent) setScrollTop(clamped);
    scheduleVisibleRangeUpdateRef.current();
  }, []);

  const handleScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    scrollTopRef.current = el.scrollTop;
    if (!scrubbing && onEnsureRange && !loadingMore) {
      const flatIndex = layoutParamsRef.current
        ? gridFlatIndexAtScrollTop(layoutParamsRef.current, el.scrollTop)
        : findFlatIndexAtScrollTop(rowsRef.current, sectionOffsetsRef.current, el.scrollTop);
      const overscan = LIBRARY_PAGE_SIZE;
      void onEnsureRange(
        Math.max(0, flatIndex - overscan),
        Math.min(totalCount, flatIndex + overscan + LIBRARY_PAGE_SIZE),
      );
      onEvictOutside?.(flatIndex);
    } else if (
      !scrubbing &&
      hasMore &&
      onLoadMore &&
      !loadingMore &&
      !loadMoreRequestedRef.current
    ) {
      const remaining = el.scrollHeight - (el.scrollTop + el.clientHeight);
      if (remaining <= Math.max(el.clientHeight * 1.5, 600)) {
        loadMoreRequestedRef.current = true;
        onLoadMore();
      }
    }
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      scheduleVisibleRangeUpdateRef.current();
    });
  }, [scrubbing, hasMore, onLoadMore, loadingMore, onEnsureRange, onEvictOutside, totalCount]);

  const handleCellClick = (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
    handlePhotoCellTap(photo.id, e, {
      onModifierSelect: () => onSelect?.(photo, flatIndex, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }),
      onSingle: () => {
        onSelect?.(photo, flatIndex, { ctrl: false, shift: false });
        if (touchPrimary) onPreview(photo.id);
      },
      onDouble: () => onOpen(photo.id),
    });
  };

  const handleCellDoubleClick = (photoId: string) => {
    handlePhotoCellDoubleTap({
      onSingle: () => {},
      onDouble: () => onOpen(photoId),
    });
  };

  const resolveContextMenuScopedIds = useCallback(
    (photoId: string) => {
      if (selectedIds && selectedIds.size > 0 && selectedIds.has(photoId)) {
        return [...selectedIds];
      }
      return [photoId];
    },
    [selectedIds],
  );

  const openContextMenu = (
    photo: PhotoSummary,
    flatIndex: number,
    touch = false,
    coords?: { x: number; y: number },
  ) => {
    cancelPendingTap();
    const scopedIds = resolveContextMenuScopedIds(photo.id);
    if (!selectedIds?.has(photo.id)) {
      onSelect?.(photo, flatIndex, { ctrl: false, shift: false, replace: true });
    }
    setContextMenu({
      photo,
      flatIndex,
      x: coords?.x ?? 0,
      y: coords?.y ?? 0,
      scopedIds,
      touch,
    });
  };

  const handleContextMenu = (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    openContextMenu(photo, flatIndex, false, { x: e.clientX, y: e.clientY });
  };

  const photoContextPointerProps = (photo: PhotoSummary, flatIndex: number) =>
    touchPrimary
      ? {
          onPointerDown: (e: React.PointerEvent) => {
            contextLongPressTargetRef.current = { photo, flatIndex };
            photoLongPressHandlers.onPointerDown(e);
          },
          onPointerMove: photoLongPressHandlers.onPointerMove,
          onPointerUp: photoLongPressHandlers.onPointerUp,
          onPointerCancel: photoLongPressHandlers.onPointerCancel,
        }
      : {};

  useEffect(() => {
    if (!loadingMore) {
      loadMoreRequestedRef.current = false;
    }
  }, [loadingMore]);

  useEffect(() => {
    if (!hasMore || !onLoadMore || loadingMore) return;
    const el = viewportRef.current;
    if (!el) return;
    if (el.scrollHeight <= el.clientHeight + 1) {
      onLoadMore();
    }
  }, [sections, hasMore, onLoadMore, loadingMore, viewport.height]);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const observer = new ResizeObserver(() => {
      setViewport({ width: el.clientWidth, height: el.clientHeight });
    });
    observer.observe(el);
    setViewport({ width: el.clientWidth, height: el.clientHeight });
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    el.scrollTop = 0;
    scrollTopRef.current = 0;
    lastVisibleRowsRef.current = { first: -1, last: -1 };
    setScrollTop(0);
  }, [viewMode]);

  const isRowLayout = config.layout === 'list' || config.layout === 'details';
  const { CELL, GAP, columns, gridWidth, rowHeight } = useMemo(() => {
    const gap = config.gap;
    if (isRowLayout) {
      return {
        CELL: viewport.width - PADDING * 2,
        GAP: gap,
        columns: 1,
        gridWidth: viewport.width - PADDING * 2,
        rowHeight: config.cellH,
      };
    }
    const cellW = config.cellW;
    const cellH = config.cellH;
    const usableWidth = Math.max(viewport.width - PADDING * 2, cellW);
    const cols = Math.max(1, Math.floor((usableWidth + gap) / (cellW + gap)));
    return {
      CELL: cellW,
      GAP: gap,
      columns: cols,
      gridWidth: cols * (cellW + gap) - gap,
      rowHeight: cellH,
    };
  }, [config, isRowLayout, viewport.width]);

  const showHeaders =
    (sectionBoundaries && sectionBoundaries.length > 0) ||
    sections.length > 1 ||
    (sections.length === 1 && sections[0].title !== '');
  const detailsHeaderH = config.layout === 'details' ? (config.headerH ?? 32) : 0;
  const effectiveTotal = totalCount > 0 ? totalCount : sections.reduce((n, s) => n + s.photos.length, 0);
  const boundaries = sectionBoundaries ?? [];

  const photoById = useMemo(() => {
    if (!contextMenu) return null;
    const map = new Map<string, PhotoSummary>();
    for (const section of sections) {
      for (const photo of section.photos) map.set(photo.id, photo);
    }
    return map;
  }, [sections, contextMenu]);

  const contextMenuBackupIds = useCallback(
    (scopedIds: string[]) => {
      if (!photoById) return [];
      return scopedIds.filter((id) => {
        const photo = photoById.get(id);
        if (!photo) return false;
        return isDownloadablePhoto ? isDownloadablePhoto(photo) : !!photo.fromBackup;
      });
    },
    [photoById, isDownloadablePhoto],
  );

  const contextMenuAnalyzableIds = useCallback(
    (scopedIds: string[]) => {
      if (!photoById) return [];
      return scopedIds.filter((id) => {
        const photo = photoById.get(id);
        return photo != null && effectiveMediaKind(photo) === 'photo';
      });
    },
    [photoById],
  );

  const contextMenuStraightenableIds = useCallback(
    (scopedIds: string[]) => {
      if (!photoById) return [];
      return scopedIds.filter((id) => {
        const photo = photoById.get(id);
        return photo != null && isRepairablePhoto(photo);
      });
    },
    [photoById],
  );

  const contextMenuDeletableIds = useCallback(
    (scopedIds: string[]) => {
      if (!photoById) return [];
      return scopedIds.filter((id) => {
        const photo = photoById.get(id);
        if (!photo) return false;
        return isDeletablePhoto ? isDeletablePhoto(photo) : true;
      });
    },
    [photoById, isDeletablePhoto],
  );

  const contextMenuCopyOnly = useCallback(
    (scopedIds: string[]) => {
      if (!photoById || scopedIds.length === 0) return false;
      return scopedIds.every((id) => {
        const photo = photoById.get(id);
        return !!photo && (isDeletablePhoto ? !isDeletablePhoto(photo) : false);
      });
    },
    [photoById, isDeletablePhoto],
  );

  const useLazySectionLayout = !!(sectionBoundaries && effectiveTotal > 0);

  const layoutParams = useMemo((): GridLayoutParams | null => {
    if (!useLazySectionLayout) return null;
    return {
      totalCount: effectiveTotal,
      sectionBoundaries: boundaries,
      columns,
      rowHeight,
      gap: GAP,
      showHeaders: boundaries.length > 0,
      detailsHeaderHeight: detailsHeaderH,
      viewportHeight: viewport.height,
    };
  }, [
    useLazySectionLayout,
    effectiveTotal,
    boundaries,
    columns,
    rowHeight,
    GAP,
    detailsHeaderH,
    viewport.height,
  ]);

  const { rows, contentHeight, sectionOffsets, scrubberMarkers } = useMemo(() => {
    if (layoutParams) {
      const model = buildGridLayoutModel(layoutParams);
      return {
        rows: [] as LayoutRow[],
        contentHeight: model.contentHeight,
        sectionOffsets: [0],
        scrubberMarkers: model.scrubberMarkers,
      };
    }

    const layout: LayoutRow[] = [];
    const offsets: number[] = [];
    const markers: ScrubberMarker[] = [];
    let lastMarkerLabel = '';
    let y = PADDING + detailsHeaderH;
    let flatOffset = 0;
    for (let si = 0; si < sections.length; si++) {
      const section = sections[si];
      offsets[si] = flatOffset;
      if (showHeaders) {
        layout.push({ type: 'header', title: section.title, count: section.photos.length, y });
        markers.push({ y, label: section.title });
        y += SECTION_HEADER_HEIGHT;
      }
      for (let i = 0; i < section.photos.length; i += columns) {
        layout.push({
          type: 'photos',
          sectionIndex: si,
          startIndex: i,
          count: Math.min(columns, section.photos.length - i),
          y,
        });
        if (!showHeaders) {
          const photo = section.photos[i]!;
          const label = photoDateLabel(photo);
          if (label !== lastMarkerLabel) {
            markers.push({ y, label });
            lastMarkerLabel = label;
          }
        }
        y += rowHeight + GAP;
      }
      flatOffset += section.photos.length;
      if (showHeaders) y += 8;
    }
    return {
      rows: layout,
      contentHeight: Math.max(y - GAP + PADDING, viewport.height),
      sectionOffsets: offsets,
      scrubberMarkers: markers,
    };
  }, [layoutParams, sections, sectionBoundaries, boundaries, effectiveTotal, columns, showHeaders, rowHeight, GAP, detailsHeaderH, viewport.height]);

  layoutParamsRef.current = layoutParams;

  const resolveYForFlatIndex = useCallback(
    (flatIndex: number): number | null => {
      if (layoutParams) return gridYForFlatIndex(layoutParams, flatIndex);
      return findYForFlatIndex(rowsRef.current, sectionOffsetsRef.current, flatIndex);
    },
    [layoutParams],
  );

  const lazyVisibleRows = useMemo(() => {
    if (!layoutParams) return null;
    const { first, last } = visibleRowRange;
    const built: LayoutRow[] = [];
    for (let i = first; i <= last; i++) {
      const geo = layoutRowGeometry(i, layoutParams);
      if (!geo) continue;
      if (geo.row.type === 'header') {
        built.push({ type: 'header', title: geo.row.title, count: geo.row.count, y: geo.row.y });
      } else {
        built.push({
          type: 'photos',
          sectionIndex: 0,
          startIndex: geo.row.flatStart,
          count: geo.row.count,
          y: geo.row.y,
        });
      }
    }
    return built;
  }, [layoutParams, visibleRowRange]);

  useEffect(() => {
    scrollToSync(0);
  }, [resetScrollKey, scrollToSync]);

  rowsRef.current = rows;
  sectionOffsetsRef.current = sectionOffsets;

  const useEstimatedScrubber = totalCount > loadedCount && totalCount > 1;
  const scrubberContentHeight = useMemo(() => {
    if (!useEstimatedScrubber) return contentHeight;
    return Math.max(
      contentHeight,
      estimateGridContentHeight({
        totalCount,
        columns,
        rowHeight,
        gap: GAP,
        detailsHeaderHeight: detailsHeaderH,
        estimatedSectionCount: showHeaders ? Math.max(1, Math.ceil(totalCount / 50)) : 0,
      }),
    );
  }, [
    useEstimatedScrubber,
    contentHeight,
    totalCount,
    columns,
    rowHeight,
    GAP,
    detailsHeaderH,
    showHeaders,
  ]);

  const scrubberMaxScroll = Math.max(scrubberContentHeight - viewport.height, 0);

  const targetIndexFromScrubTop = useCallback(
    (estimatedTop: number) => {
      if (scrubberMaxScroll <= 0) return 0;
      const ratio = Math.min(1, Math.max(0, estimatedTop / scrubberMaxScroll));
      return Math.min(totalCount - 1, Math.max(0, Math.round(ratio * (totalCount - 1))));
    },
    [scrubberMaxScroll, totalCount],
  );

  /** Cheap live preview while dragging — scroll loaded content only, no network. */
  const handleScrubScroll = useCallback(
    (estimatedTop: number) => {
      lastScrubEstimatedTopRef.current = estimatedTop;

      if (!useEstimatedScrubber) {
        scrollToSync(estimatedTop, true);
        return;
      }

      const targetIndex = targetIndexFromScrubTop(estimatedTop);
      if (targetIndex < loadedCount) {
        const y = resolveYForFlatIndex(targetIndex);
        scrollToSync(y ?? 0, true);
        return;
      }

      const el = viewportRef.current;
      if (el) {
        scrollToSync(el.scrollHeight - el.clientHeight, true);
      }
    },
    [useEstimatedScrubber, scrollToSync, targetIndexFromScrubTop, loadedCount],
  );

  /** Load target page(s) once when the user releases the scrubber. */
  const commitScrubPosition = useCallback(
    async (estimatedTop: number) => {
      if (!useEstimatedScrubber || !onEnsureLoaded) {
        scrollToSync(estimatedTop, false);
        return;
      }

      const targetIndex = targetIndexFromScrubTop(estimatedTop);
      if (targetIndex >= loadedCount) {
        const gen = ++scrubCommitGenRef.current;
        pendingScrollIndexRef.current = targetIndex;
        await onEnsureLoaded(targetIndex);
        if (gen !== scrubCommitGenRef.current) return;
        return;
      }

      const y = resolveYForFlatIndex(targetIndex);
      scrollToSync(y ?? 0, false);
    },
    [useEstimatedScrubber, onEnsureLoaded, scrollToSync, targetIndexFromScrubTop, loadedCount, resolveYForFlatIndex],
  );

  const handleScrubbingChange = useCallback((active: boolean) => {
    setScrubbing(active);
  }, []);

  useLayoutEffect(() => {
    const targetIndex = pendingScrollIndexRef.current;
    if (targetIndex === null) return;
    const y = resolveYForFlatIndex(targetIndex);
    if (y === null) return;
    pendingScrollIndexRef.current = null;
    scrollToSync(y);
  }, [loadedCount, resolveYForFlatIndex, scrollToSync]);

  const scheduleVisibleRangeUpdate = useCallback(() => {
    const top = scrollTopRef.current;
    const height = viewportRef.current?.clientHeight ?? viewport.height;
    const isRow = config.layout === 'list' || config.layout === 'details';
    const overscanPxLocal =
      (scrubbing ? SCRUB_OVERSCAN_ROWS : isGridCompactWidth(height) ? 2 : OVERSCAN_ROWS) *
      (isRow ? config.cellH : 200);
    const rangeTop = top - overscanPxLocal;
    const rangeBottom = top + height + overscanPxLocal;
    const { first, last } = layoutParams
      ? gridVisibleLayoutRowRange(layoutParams, rangeTop, rangeBottom)
      : findVisibleRowRange(rows, rangeTop, rangeBottom, rowHeight);
    if (!scrubbing) setScrollTop(top);
    const prev = lastVisibleRowsRef.current;
    if (prev.first === first && prev.last === last) return;
    lastVisibleRowsRef.current = { first, last };
    setVisibleRowRange({ first, last });
  }, [layoutParams, rows, rowHeight, scrubbing, config.layout, config.cellH, viewport.height]);

  scheduleVisibleRangeUpdateRef.current = scheduleVisibleRangeUpdate;

  /** Keep viewport position when new pages append below the fold. */
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || pendingScrollIndexRef.current !== null) return;
    const saved = scrollTopRef.current;
    if (saved > 0 && el.scrollTop < saved - 2) {
      el.scrollTop = saved;
      scheduleVisibleRangeUpdate();
    }
  }, [sections, rows, scheduleVisibleRangeUpdate]);

  useLayoutEffect(() => {
    scheduleVisibleRangeUpdate();
  }, [rows, viewport.height, rowHeight, scheduleVisibleRangeUpdate]);

  const maxScroll = scrubberMaxScroll;
  const showScrubber = maxScroll > 0 && (scrubberMarkers.length > 0 || totalCount > 1);
  const scrubberScrollTop = useMemo(() => {
    if (!useEstimatedScrubber || scrubberMaxScroll <= 0) return scrollTop;
    const flatIndex = layoutParams
      ? gridFlatIndexAtScrollTop(layoutParams, scrollTop)
      : findFlatIndexAtScrollTop(rows, sectionOffsets, scrollTop);
    const ratio = flatIndex / Math.max(totalCount - 1, 1);
    return ratio * scrubberMaxScroll;
  }, [useEstimatedScrubber, scrubberMaxScroll, scrollTop, layoutParams, rows, sectionOffsets, totalCount]);

  const isMobileViewport = isGridCompactWidth(viewport.width);
  const tileImageHeight = isMobileViewport ? 120 : TILE_IMAGE_HEIGHT;
  const effectiveScrollTop = scrollTop;
  const visible =
    layoutParams && lazyVisibleRows
      ? lazyVisibleRows
      : rows.length === 0
        ? rows
        : rows.slice(visibleRowRange.first, visibleRowRange.last + 1);

  const strictViewportBottom = effectiveScrollTop + viewport.height;
  const isRowPriority = (y: number, height: number) =>
    y + height >= effectiveScrollTop && y <= strictViewportBottom;

  const renderSimilarBadge = (photoId: string) => {
    const distance = similarDistances?.get(photoId);
    if (distance === undefined) return null;
    return (
      <span className="similar-distance-badge" title="Visual similarity (lower = closer)">
        ~{distance}
      </span>
    );
  };

  const isMultiSelected = (photoId: string) => selectedIds?.has(photoId) ?? false;

  const cellSelected = (photo: PhotoSummary) =>
    selectedPhotoId === photo.id || isMultiSelected(photo.id);

  const renderSelectionCheckbox = (photo: PhotoSummary, flatIndex: number) => {
    const checked = isMultiSelected(photo.id);
    return (
      <button
        type="button"
        className={`photo-select-check${checked ? ' checked' : ''}`}
        role="checkbox"
        aria-checked={checked}
        aria-label={`Select ${photo.name}`}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          onSelect?.(photo, flatIndex, { ctrl: true, shift: false });
        }}
      >
        {checked ? '✓' : ''}
      </button>
    );
  };

  const renderGridCell = (
    photo: PhotoSummary,
    flatIndex: number,
    style: React.CSSProperties,
    thumbPriority: boolean,
    extraClass = '',
  ) => (
    <div
      key={photo.id}
      className={`photo-cell${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo.id) ? ' multi-selected' : ''}${extraClass}`}
      role="button"
      tabIndex={0}
      aria-label={photo.name}
      style={style}
      onClick={(e) => handleCellClick(photo, flatIndex, e)}
      onDoubleClick={() => handleCellDoubleClick(photo.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onPreview(photo.id);
        else if (e.key === ' ') {
          e.preventDefault();
          onOpen(photo.id);
        }
      }}
      onContextMenu={(e) => handleContextMenu(photo, flatIndex, e)}
      {...photoContextPointerProps(photo, flatIndex)}
    >
      {renderSelectionCheckbox(photo, flatIndex)}
      <ThumbImage photoId={photo.id} cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs} priority={thumbPriority ? 'visible' : 'overscan'} />
      {renderSimilarBadge(photo.id)}
      {mediaBadge(photo)}
      {photo.backupSource === 'messages' && (
        <span className="message-badge" title="From text messages">
          💬
        </span>
      )}
      {config.showHoverLabel && (
        <span className="photo-label">
          {photo.name}
          {photo.hasEdits && <span className="edited-badge">●</span>}
        </span>
      )}
    </div>
  );

  const renderTileCell = (
    photo: PhotoSummary,
    flatIndex: number,
    style: React.CSSProperties,
    thumbPriority: boolean,
  ) => (
    <div
      key={photo.id}
      className={`photo-cell photo-cell-tile${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo.id) ? ' multi-selected' : ''}`}
      role="button"
      tabIndex={0}
      aria-label={photo.name}
      style={style}
      onClick={(e) => handleCellClick(photo, flatIndex, e)}
      onDoubleClick={() => handleCellDoubleClick(photo.id)}
      onKeyDown={(e) => {
        if (e.key === 'Enter') onPreview(photo.id);
        else if (e.key === ' ') {
          e.preventDefault();
          onOpen(photo.id);
        }
      }}
      onContextMenu={(e) => handleContextMenu(photo, flatIndex, e)}
      {...photoContextPointerProps(photo, flatIndex)}
    >
      <div className="tile-thumb-wrap" style={{ height: tileImageHeight }}>
        {renderSelectionCheckbox(photo, flatIndex)}
        <ThumbImage photoId={photo.id} cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs} priority={thumbPriority ? 'visible' : 'overscan'} />
        {renderSimilarBadge(photo.id)}
        {mediaBadge(photo)}
        {photo.backupSource === 'messages' && (
          <span className="message-badge" title="From text messages">
            💬
          </span>
        )}
      </div>
      <div className="tile-caption">
        <span className="tile-name" title={photo.name}>
          {photo.name}
          {photo.hasEdits && <span className="edited-badge">●</span>}
        </span>
        <span className="tile-meta">{photoTypeLabel(photo)}</span>
      </div>
    </div>
  );

  const renderListRow = (photo: PhotoSummary, flatIndex: number, y: number, thumbPriority: boolean) => {
    const thumb = config.thumbSize ?? 20;
    return (
      <div
        key={photo.id}
        className={`photo-list-row${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo.id) ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={{ top: y, height: rowHeight, width: gridWidth }}
        onClick={(e) => handleCellClick(photo, flatIndex, e)}
        onDoubleClick={() => handleCellDoubleClick(photo.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPreview(photo.id);
          else if (e.key === ' ') {
            e.preventDefault();
            onOpen(photo.id);
          }
        }}
        onContextMenu={(e) => handleContextMenu(photo, flatIndex, e)}
        {...photoContextPointerProps(photo, flatIndex)}
      >
        <span className="photo-list-thumb" style={{ width: thumb, height: thumb }}>
          {renderSelectionCheckbox(photo, flatIndex)}
          <ThumbImage photoId={photo.id} cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs} priority={thumbPriority ? 'visible' : 'overscan'} />
        </span>
        <span className="photo-list-name" title={photo.name}>
          {photo.name}
          {photo.hasEdits && <span className="edited-badge">●</span>}
        </span>
        {similarDistances?.has(photo.id) && (
          <span className="photo-list-meta similar-distance-text">
            ~{similarDistances.get(photo.id)}
          </span>
        )}
        {effectiveMediaKind(photo) === 'video' && (
          <span className="photo-list-meta">
            {photo.durationMs !== undefined ? formatDuration(photo.durationMs) : 'Video'}
          </span>
        )}
        {effectiveMediaKind(photo) === 'audio' && (
          <span className="photo-list-meta">
            {photo.durationMs !== undefined ? formatDuration(photo.durationMs) : 'Music'}
          </span>
        )}
      </div>
    );
  };

  const renderDetailsRow = (photo: PhotoSummary, flatIndex: number, y: number, thumbPriority: boolean) => {
    const thumb = config.thumbSize ?? 16;
    return (
      <div
        key={photo.id}
        className={`photo-details-row${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo.id) ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={{ top: y, height: rowHeight, width: gridWidth }}
        onClick={(e) => handleCellClick(photo, flatIndex, e)}
        onDoubleClick={() => handleCellDoubleClick(photo.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPreview(photo.id);
          else if (e.key === ' ') {
            e.preventDefault();
            onOpen(photo.id);
          }
        }}
        onContextMenu={(e) => handleContextMenu(photo, flatIndex, e)}
        {...photoContextPointerProps(photo, flatIndex)}
      >
        <span className="details-col details-col-name">
          <span className="photo-list-thumb" style={{ width: thumb, height: thumb }}>
            {renderSelectionCheckbox(photo, flatIndex)}
            <ThumbImage photoId={photo.id} cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs} priority={thumbPriority ? 'visible' : 'overscan'} />
          </span>
          <span className="photo-list-name" title={photo.name}>
            {photo.name}
            {photo.hasEdits && <span className="edited-badge">●</span>}
          </span>
        </span>
        <span className="details-col details-col-date">{formatDate(photo.mtimeMs)}</span>
        <span className="details-col details-col-type">{photoTypeLabel(photo)}</span>
        <span className="details-col details-col-size">{formatBytes(photo.size)}</span>
        <span className="details-col details-col-dim">{photoDimensions(photo)}</span>
      </div>
    );
  };

  const viewportClass =
    config.layout === 'details'
      ? 'grid-viewport grid-viewport-details'
      : config.layout === 'list'
        ? 'grid-viewport grid-viewport-list'
        : 'grid-viewport';

  return (
    <div className={`grid-viewport-wrap${showScrubber ? ' has-scrubber' : ''}`}>
    <div ref={viewportRef} className={viewportClass} onScroll={handleScroll}>
      {config.layout === 'details' && (
        <div className="photo-details-header" style={{ width: gridWidth }}>
          <span className="details-col details-col-name">Name</span>
          <span className="details-col details-col-date">Date modified</span>
          <span className="details-col details-col-type">Type</span>
          <span className="details-col details-col-size">Size</span>
          <span className="details-col details-col-dim">Dimensions</span>
        </div>
      )}
      <div
        className="grid-inner"
        style={{
          height: contentHeight,
          width: isRowLayout ? '100%' : gridWidth,
          paddingLeft: isRowLayout ? PADDING : undefined,
          paddingRight: isRowLayout ? PADDING : undefined,
        }}
      >
        {visible.map((row) => {
          if (row.type === 'header') {
            return (
              <div
                key={`h-${row.title}-${row.y}`}
                className="grid-section-header"
                style={{
                  top: row.y,
                  left: isRowLayout ? PADDING : 0,
                  right: isRowLayout ? PADDING : 0,
                }}
              >
                <span>{row.title}</span>
                <span className="grid-section-count">{row.count}</span>
              </div>
            );
          }
          const baseFlat = sectionBoundaries?.length
            ? row.startIndex
            : sectionOffsets[row.sectionIndex]! + row.startIndex;
          const photos: PhotoSummary[] = [];
          const flatIndices: number[] = [];
          for (let col = 0; col < row.count; col++) {
            const flatIndex = baseFlat + col;
            const photo =
              getPhotoAt?.(flatIndex) ??
              sections[row.sectionIndex]?.photos[row.startIndex + col];
            if (photo) {
              photos.push(photo);
              flatIndices.push(flatIndex);
            }
          }
          const thumbPriority = isRowPriority(row.y, rowHeight);
          if (config.layout === 'list') {
            return photos.map((photo, col) =>
              renderListRow(photo, flatIndices[col]!, row.y, thumbPriority),
            );
          }
          if (config.layout === 'details') {
            return photos.map((photo, col) =>
              renderDetailsRow(photo, flatIndices[col]!, row.y, thumbPriority),
            );
          }
          if (photos.length < row.count && sectionBoundaries?.length) {
            const cells = [];
            for (let col = 0; col < row.count; col++) {
              const flatIndex = baseFlat + col;
              const photo = getPhotoAt?.(flatIndex);
              const style = {
                top: row.y,
                left: col * (CELL + GAP),
                width: CELL,
                height: config.layout === 'tiles' ? config.cellH : CELL,
              };
              if (photo) {
                cells.push(
                  config.layout === 'tiles'
                    ? renderTileCell(photo, flatIndex, style, thumbPriority)
                    : renderGridCell(photo, flatIndex, style, thumbPriority),
                );
              } else {
                cells.push(
                  <div key={`sk-${flatIndex}`} className="photo-cell skeleton" style={style} aria-hidden />,
                );
              }
            }
            return cells;
          }
          return photos.map((photo, col) => {
            const style = {
              top: row.y,
              left: col * (CELL + GAP),
              width: CELL,
              height: config.layout === 'tiles' ? config.cellH : CELL,
            };
            return config.layout === 'tiles'
              ? renderTileCell(photo, flatIndices[col]!, style, thumbPriority)
              : renderGridCell(photo, flatIndices[col]!, style, thumbPriority);
          });
        })}
      </div>
      {(loadingMore || (onEnsureRange && loadedCount < totalCount)) && (
        <div className="grid-load-more" aria-live="polite">
          {loadingMore ? 'Loading more photos…' : null}
        </div>
      )}
      {contextMenu && (
        <PhotoContextMenu
          state={contextMenu}
          selectedCount={contextMenu.scopedIds.length}
          onClose={() => setContextMenu(null)}
          onOpen={onOpen}
          onPreview={onPreview}
          onEditMetadata={onEditMetadata}
          onEdit={onEdit}
          onShowSimilar={onShowSimilar}
          onViewInMessages={onViewInMessages}
          onDownload={
            onDownloadBackup && contextMenuBackupIds(contextMenu.scopedIds).length > 0
              ? () => onDownloadBackup(contextMenuBackupIds(contextMenu.scopedIds))
              : undefined
          }
          downloadSelectionCount={(() => {
            const n = contextMenuBackupIds(contextMenu.scopedIds).length;
            return n > 1 ? n : undefined;
          })()}
          onSlideshow={
            onSlideshow
              ? () => {
                  onSlideshow(contextMenu.scopedIds, contextMenu.photo.id);
                }
              : undefined
          }
          slideshowSelectionCount={
            contextMenu.scopedIds.length > 1 ? contextMenu.scopedIds.length : undefined
          }
          onAiAnalyze={
            onAiAnalyze && contextMenuAnalyzableIds(contextMenu.scopedIds).length > 0
              ? () => onAiAnalyze(contextMenuAnalyzableIds(contextMenu.scopedIds))
              : undefined
          }
          aiAnalyzeSelectionCount={(() => {
            const n = contextMenuAnalyzableIds(contextMenu.scopedIds).length;
            return n > 1 ? n : undefined;
          })()}
          onRepair={onRepair}
          onStraighten={
            onStraighten && contextMenuStraightenableIds(contextMenu.scopedIds).length > 0
              ? () => onStraighten(contextMenuStraightenableIds(contextMenu.scopedIds))
              : undefined
          }
          straightenSelectionCount={(() => {
            const n = contextMenuStraightenableIds(contextMenu.scopedIds).length;
            return n > 1 ? n : undefined;
          })()}
          onSendToFolder={
            onSendToFolder
              ? () => {
                  onSendToFolder(contextMenu.scopedIds);
                }
              : undefined
          }
          copyOnly={contextMenuCopyOnly(contextMenu.scopedIds)}
          onDelete={
            onDeleteSelected && contextMenuDeletableIds(contextMenu.scopedIds).length > 0
              ? () => {
                  onDeleteSelected(contextMenuDeletableIds(contextMenu.scopedIds));
                }
              : undefined
          }
        />
      )}
    </div>
    {showScrubber && (
      <ScrollScrubber
        markers={scrubberMarkers}
        contentHeight={scrubberContentHeight}
        scrollTop={scrubberScrollTop}
        maxScroll={maxScroll}
        viewportHeight={viewport.height}
        onScrollTo={handleScrubScroll}
        onScrubCommit={(top) => void commitScrubPosition(top)}
        onScrubbingChange={handleScrubbingChange}
      />
    )}
    </div>
  );
}

export default memo(PhotoGrid);
