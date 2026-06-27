import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatDate, formatDuration } from '../format';
import { useLongPress } from '../hooks/useLongPress';
import { usePhotoCellTap } from '../hooks/usePhotoCellTap';
import { useViewport } from '../hooks/useViewport';
import { isGridCompactWidth } from '../platform/breakpoints';
import {
  filterAnalyzableIds,
  filterBackupIds,
  filterDeletableIds,
  filterStraightenableIds,
  isCopyOnlyScope,
  resolveContextMenuScopedIds,
} from '../shared/contextMenuScope';
import {
  expandLivePhotoAnalyzeIds,
  normalizeLivePhotoSelectionId,
  normalizeLivePhotoSelectionIds,
} from '../shared/livePhotoView';
import { effectiveMediaKind } from '../shared/mediaKind';
import { isRepairablePhoto } from '../shared/imageRepair';
import { recordSortDateMs } from '../shared/recordSortDate';
import { estimateGridContentHeight, LIBRARY_PAGE_SIZE } from '../shared/photoPagination';
import { EMPTY_PHOTOS_SESSION_META } from '@kernel/library-grid';
import type { PhotoSection, PhotoSummary, SectionBoundary } from '../shared/types';
import { getViewConfig, type LibraryViewMode } from '../shared/viewMode';
import PhotoContextMenu, { type PhotoContextMenuState } from './PhotoContextMenu';
import ScrollScrubber, { type ScrubberMarker } from './ScrollScrubber';
import { thumbLoader } from '../media/ThumbLoader';
import ThumbImage from './grid/ThumbImage';
import {
  buildGridLayoutModel,
  findFlatIndexAtScrollTop as gridFlatIndexAtScrollTop,
  findVisibleLayoutRowRange as gridVisibleLayoutRowRange,
  findYForFlatIndex as gridYForFlatIndex,
  layoutRowGeometry,
  type GridLayoutParams,
  type SectionLayoutChunk,
} from './grid/gridLayout';
import { PhotoGridCell } from './grid/PhotoGridCell';

const PADDING = 20;
const SECTION_HEADER_HEIGHT = 44;
const OVERSCAN_ROWS = 4;
const SCRUB_OVERSCAN_ROWS = 1;
const TILE_IMAGE_HEIGHT = 160;
const SCRUBBER_UPDATE_MS = 120;
const SCROLL_END_MS = 150;
const EVICT_ANCHOR_STEP = LIBRARY_PAGE_SIZE / 2;

/** Survives PhotoGrid remounts within the same filter/session (e.g. selection bar insert). */
const gridScrollCache = new Map<string | number, number>();

const EMPTY_SECTIONS: PhotoSection[] = [];

function scrollCacheKey(sessionId: number | undefined, resetScrollKey: string | number): string | number {
  return sessionId != null ? sessionId : resetScrollKey;
}

interface Props {
  sections: PhotoSection[];
  sectionBoundaries?: SectionBoundary[];
  getPhotoAt?: (flatIndex: number) => PhotoSummary | undefined;
  viewMode: LibraryViewMode;
  selectedPhotoId?: string | null;
  selectedIds?: Set<string>;
  /** Maps grid rows to canonical selection ids (live photo stills). Defaults to photo.id. */
  resolveSelectionId?: (photo: PhotoSummary) => string;
  similarDistances?: Map<string, number>;
  onPreview: (photoId: string, flatIndex?: number) => void;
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
  onRestoreStraighten?: (photoId: string) => void;
  onDeleteSelected?: (photoIds: string[]) => void;
  onSlideshow?: (photoIds: string[], startAtId: string) => void;
  onViewInMessages?: (link: import('../shared/types').PhoneMessageLink) => void;
  onDownloadBackup?: (photoIds: string[]) => void;
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean;
  isDeletablePhoto?: (photo: PhotoSummary) => boolean;
  loadingMore?: boolean;
  totalCount?: number;
  loadedCount?: number;
  onEnsureLoaded?: (flatIndex: number) => void | Promise<void>;
  onEnsureRange?: (start: number, end: number) => void | Promise<void>;
  onEnsurePage?: (page: number) => void | Promise<void>;
  onEvictOutside?: (anchor: number) => void;
  resetScrollKey?: string | number;
  /** Bumped on query session change — resets scroll to top (preferred over resetScrollKey). */
  sessionId?: number;
  /** Bumped on cell mutations; stabilizes memo for windowed grids. */
  cellRevision?: number;
  lazyFetchEnabled?: boolean;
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
  if (rows.length === 0) return 0;
  const threshold = scrollTop + 24;
  let lo = 0;
  let hi = rows.length - 1;
  let lastWithin = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (rows[mid]!.y <= threshold) {
      lastWithin = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (lastWithin < 0) return 0;
  for (let i = lastWithin; i >= 0; i--) {
    const row = rows[i]!;
    if (row.type === 'photos') return sectionOffsets[row.sectionIndex]! + row.startIndex;
  }
  return 0;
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
  const ms = recordSortDateMs(photo);
  if (ms === null) return 'Unknown date';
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
  resolveSelectionId: resolveSelectionIdProp,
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
  onRestoreStraighten,
  onDeleteSelected,
  onSlideshow,
  onViewInMessages,
  onDownloadBackup,
  isDownloadablePhoto,
  isDeletablePhoto,
  loadingMore = false,
  totalCount = 0,
  loadedCount = 0,
  onEnsureLoaded,
  onEnsureRange,
  onEnsurePage,
  onEvictOutside,
  resetScrollKey = 0,
  sessionId,
  cellRevision: _cellRevision = 0,
  lazyFetchEnabled = true,
}: Props) {
  const resolveSelectionId = useCallback(
    (photo: PhotoSummary) =>
      resolveSelectionIdProp?.(photo) ?? normalizeLivePhotoSelectionId(photo, photo.id),
    [resolveSelectionIdProp],
  );

  const scrollSessionKey = sessionId != null ? sessionId : resetScrollKey;
  const scrollCacheId = scrollCacheKey(sessionId, resetScrollKey);
  const lastScrollSessionRef = useRef(scrollSessionKey);
  const config = getViewConfig(viewMode);
  const viewportRef = useRef<HTMLDivElement>(null);
  const scrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const lastVisibleRowsRef = useRef({ first: -1, last: -1 });
  const rowsRef = useRef<LayoutRow[]>([]);
  const sectionOffsetsRef = useRef<number[]>([]);
  const layoutParamsRef = useRef<GridLayoutParams | null>(null);
  const sectionChunksRef = useRef<SectionLayoutChunk[]>([]);
  const pendingScrollIndexRef = useRef<number | null>(null);
  const lastScrubEstimatedTopRef = useRef(0);
  const scrubCommitGenRef = useRef(0);
  const scrubbingRef = useRef(false);
  const lastEnsureAnchorRef = useRef(-1);
  const scrubberThrottleRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollEndTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [scrubberScrollTop, setScrubberScrollTop] = useState(0);
  const [visibleRowRange, setVisibleRowRange] = useState({ first: 0, last: 0 });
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
  const scheduleScrubberUpdateRef = useRef<(top: number) => void>(() => {});

  const syncScrubberScrollTop = useCallback((top: number) => {
    setScrubberScrollTop(top);
  }, []);

  const scheduleScrubberUpdate = useCallback(
    (top: number) => {
      if (scrubberThrottleRef.current === null) {
        scrubberThrottleRef.current = setTimeout(() => {
          scrubberThrottleRef.current = null;
          syncScrubberScrollTop(top);
        }, SCRUBBER_UPDATE_MS);
      }
      if (scrollEndTimerRef.current !== null) clearTimeout(scrollEndTimerRef.current);
      scrollEndTimerRef.current = setTimeout(() => {
        scrollEndTimerRef.current = null;
        if (scrubberThrottleRef.current !== null) {
          clearTimeout(scrubberThrottleRef.current);
          scrubberThrottleRef.current = null;
        }
        syncScrubberScrollTop(top);
      }, SCROLL_END_MS);
    },
    [syncScrubberScrollTop],
  );

  scheduleScrubberUpdateRef.current = scheduleScrubberUpdate;

  const scrollToSync = useCallback((top: number, silent = false) => {
    const el = viewportRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    const prevTop = scrollTopRef.current;
    el.scrollTop = clamped;
    scrollTopRef.current = clamped;
    gridScrollCache.set(scrollCacheId, clamped);
    if (Math.abs(clamped - prevTop) > 1) {
      lastVisibleRowsRef.current = { first: -1, last: -1 };
    }
    if (!silent) syncScrubberScrollTop(clamped);
    if (!scrubbingRef.current) {
      scheduleVisibleRangeUpdateRef.current();
    }
  }, [scrollCacheId, syncScrubberScrollTop]);

  const handleScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    scrollTopRef.current = el.scrollTop;
    gridScrollCache.set(scrollCacheId, el.scrollTop);
    if (!scrubbingRef.current) {
      thumbLoader.notifyScrollActivity();
      scheduleScrubberUpdateRef.current(el.scrollTop);
    }
    if (scrollRafRef.current !== null) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = null;
      scheduleVisibleRangeUpdateRef.current();
    });
  }, [scrollCacheId]);

  const handleCellClick = useCallback(
    (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
      handlePhotoCellTap(photo.id, e, {
        onModifierSelect: () =>
          onSelect?.(photo, flatIndex, { ctrl: e.ctrlKey || e.metaKey, shift: e.shiftKey }),
        onSingle: () => {
          onSelect?.(photo, flatIndex, { ctrl: false, shift: false });
          if (touchPrimary) onPreview(photo.id, flatIndex);
        },
        onDouble: () => onOpen(photo.id),
      });
    },
    [handlePhotoCellTap, onSelect, touchPrimary, onPreview, onOpen],
  );

  const preventCellFocusScroll = useCallback((e: React.MouseEvent) => {
    if (e.button === 0) e.preventDefault();
  }, []);

  const handleCellDoubleClick = useCallback(
    (photoId: string) => {
      handlePhotoCellDoubleTap({
        onSingle: () => {},
        onDouble: () => onOpen(photoId),
      });
    },
    [handlePhotoCellDoubleTap, onOpen],
  );

  const handleSelectCheckbox = useCallback(
    (photo: PhotoSummary, flatIndex: number) => {
      cancelPendingTap();
      onSelect?.(photo, flatIndex, { ctrl: true, shift: false });
    },
    [cancelPendingTap, onSelect],
  );

  const resolveScopedIds = useCallback(
    (photo: PhotoSummary) => resolveContextMenuScopedIds(resolveSelectionId(photo), selectedIds),
    [selectedIds, resolveSelectionId],
  );

  const openContextMenu = (
    photo: PhotoSummary,
    flatIndex: number,
    touch = false,
    coords?: { x: number; y: number },
  ) => {
    cancelPendingTap();
    const scopedIds = resolveScopedIds(photo);
    if (!selectedIds?.has(resolveSelectionId(photo))) {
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

  const handleContextMenu = useCallback(
    (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      openContextMenu(photo, flatIndex, false, { x: e.clientX, y: e.clientY });
    },
    // openContextMenu is recreated each render; inline the stable parts via ref would be heavier than benefit here.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openContextMenu uses latest selection state
    [cancelPendingTap, onSelect, selectedIds],
  );

  const openContextMenuFromAnchor = useCallback(
    (photo: PhotoSummary, flatIndex: number, anchor: HTMLElement) => {
      const rect = anchor.getBoundingClientRect();
      openContextMenu(photo, flatIndex, false, { x: rect.right, y: rect.bottom });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps -- openContextMenu uses latest selection state
    [cancelPendingTap, onSelect, selectedIds],
  );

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
    return () => {
      if (scrubberThrottleRef.current !== null) clearTimeout(scrubberThrottleRef.current);
      if (scrollEndTimerRef.current !== null) clearTimeout(scrollEndTimerRef.current);
    };
  }, []);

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
    lastEnsureAnchorRef.current = -1;
    syncScrubberScrollTop(0);
  }, [viewMode, syncScrubberScrollTop]);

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
  const layoutTotalCount = effectiveTotal;
  const boundaries = sectionBoundaries ?? EMPTY_PHOTOS_SESSION_META.sectionBoundaries;

  const photoById = useMemo(() => {
    if (!contextMenu) return null;
    const map = new Map<string, PhotoSummary>();
    for (const section of sections) {
      for (const photo of section.photos) map.set(photo.id, photo);
    }
    return map;
  }, [sections, contextMenu]);

  const getContextMenuPhoto = useCallback(
    (id: string) => photoById?.get(id),
    [photoById],
  );

  const contextMenuBackupIds = useCallback(
    (scopedIds: string[]) => filterBackupIds(scopedIds, getContextMenuPhoto, isDownloadablePhoto),
    [getContextMenuPhoto, isDownloadablePhoto],
  );

  const contextMenuAnalyzableIds = useCallback(
    (scopedIds: string[]) => filterAnalyzableIds(scopedIds, getContextMenuPhoto),
    [getContextMenuPhoto],
  );

  const contextMenuStraightenableIds = useCallback(
    (scopedIds: string[]) => filterStraightenableIds(scopedIds, getContextMenuPhoto),
    [getContextMenuPhoto],
  );

  const contextMenuDeletableIds = useCallback(
    (scopedIds: string[]) => filterDeletableIds(scopedIds, getContextMenuPhoto, isDeletablePhoto),
    [getContextMenuPhoto, isDeletablePhoto],
  );

  const contextMenuCopyOnly = useCallback(
    (scopedIds: string[]) => isCopyOnlyScope(scopedIds, getContextMenuPhoto, isDeletablePhoto),
    [getContextMenuPhoto, isDeletablePhoto],
  );

  // Windowed libraries pass empty sections and rely on totalCount + getPhotoAt.
  // They still need totalCount-based layout even when groupBy is none (no boundaries).
  const useLazySectionLayout =
    effectiveTotal > 0 &&
    (sections.length === 0 || !!onEnsureRange || (sectionBoundaries?.length ?? 0) > 0);
  const layoutSections = useLazySectionLayout ? EMPTY_SECTIONS : sections;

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

  const { rows, contentHeight, sectionOffsets, scrubberMarkers, sectionChunks } = useMemo(() => {
    if (layoutParams) {
      const model = buildGridLayoutModel(layoutParams);
      return {
        rows: [] as LayoutRow[],
        contentHeight: model.contentHeight,
        sectionOffsets: [0],
        scrubberMarkers: model.scrubberMarkers,
        sectionChunks: model.sectionChunks,
      };
    }

    const layout: LayoutRow[] = [];
    const offsets: number[] = [];
    const markers: ScrubberMarker[] = [];
    let lastMarkerLabel = '';
    let y = PADDING + detailsHeaderH;
    let flatOffset = 0;
    for (let si = 0; si < layoutSections.length; si++) {
      const section = layoutSections[si];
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
      sectionChunks: [] as SectionLayoutChunk[],
    };
  }, [layoutParams, layoutSections, columns, showHeaders, rowHeight, GAP, detailsHeaderH, viewport.height]);

  layoutParamsRef.current = layoutParams;
  sectionChunksRef.current = sectionChunks;

  const resolveYForFlatIndex = useCallback(
    (flatIndex: number): number | null => {
      if (layoutParams) return gridYForFlatIndex(layoutParams, flatIndex, sectionChunks);
      return findYForFlatIndex(rowsRef.current, sectionOffsetsRef.current, flatIndex);
    },
    [layoutParams, sectionChunks],
  );

  const prevColumnsRef = useRef(0);

  /** Preserve exact scroll position when column count changes (window resize). */
  useLayoutEffect(() => {
    if (viewport.width <= 0) return;
    const prevColumns = prevColumnsRef.current;
    if (prevColumns <= 0) {
      prevColumnsRef.current = columns;
      return;
    }
    if (prevColumns === columns || scrollTopRef.current <= 0) {
      prevColumnsRef.current = columns;
      return;
    }
    prevColumnsRef.current = columns;
    scrollToSync(scrollTopRef.current, true);
  }, [columns, viewport.width, scrollToSync]);

  const lazyVisibleRows = useMemo(() => {
    if (!layoutParams) return null;
    const { first, last } = visibleRowRange;
    const built: LayoutRow[] = [];
    for (let i = first; i <= last; i++) {
      const geo = layoutRowGeometry(i, layoutParams, sectionChunks);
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
  }, [layoutParams, sectionChunks, visibleRowRange]);

  useLayoutEffect(() => {
    if (lastScrollSessionRef.current === scrollSessionKey) return;
    lastScrollSessionRef.current = scrollSessionKey;
    pendingScrollIndexRef.current = null;
    scrubCommitGenRef.current += 1;
    gridScrollCache.set(scrollCacheId, 0);
    scrollToSync(0);
  }, [scrollSessionKey, scrollCacheId, scrollToSync]);

  /** Restore scroll after remount within the same session (scroll cache survives remounts). */
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const cached = gridScrollCache.get(scrollCacheId);
    if (cached != null && cached > 0 && el.scrollTop < 2 && scrollTopRef.current < 2) {
      scrollTopRef.current = cached;
      el.scrollTop = cached;
      scheduleVisibleRangeUpdateRef.current();
    }
  }, [scrollCacheId]);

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
      const y = resolveYForFlatIndex(targetIndex);
      scrollToSync(y ?? 0, true);
    },
    [useEstimatedScrubber, scrollToSync, targetIndexFromScrubTop, resolveYForFlatIndex],
  );

  /** Load target page(s) once when the user releases the scrubber. */
  const commitScrubPosition = useCallback(
    async (estimatedTop: number) => {
      if (!useEstimatedScrubber || !onEnsureLoaded) {
        scrollToSync(estimatedTop, false);
        return;
      }

      const targetIndex = targetIndexFromScrubTop(estimatedTop);
      if (!getPhotoAt?.(targetIndex)) {
        const gen = ++scrubCommitGenRef.current;
        pendingScrollIndexRef.current = targetIndex;
        await onEnsureLoaded(targetIndex);
        if (gen !== scrubCommitGenRef.current) return;
        pendingScrollIndexRef.current = null;
        const yAfterLoad = resolveYForFlatIndex(targetIndex);
        scrollToSync(yAfterLoad ?? 0, false);
        return;
      }

      pendingScrollIndexRef.current = null;
      const y = resolveYForFlatIndex(targetIndex);
      scrollToSync(y ?? 0, false);
    },
    [useEstimatedScrubber, onEnsureLoaded, scrollToSync, targetIndexFromScrubTop, getPhotoAt, resolveYForFlatIndex],
  );

  const handleScrubbingChange = useCallback((active: boolean) => {
    scrubbingRef.current = active;
    if (active) {
      thumbLoader.notifyScrollActivity();
    } else {
      thumbLoader.endScrollActivity();
      queueMicrotask(() => scheduleVisibleRangeUpdateRef.current());
    }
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
    const isScrubbing = scrubbingRef.current;
    const overscanPxLocal =
      (isScrubbing ? SCRUB_OVERSCAN_ROWS : isGridCompactWidth(height) ? 2 : OVERSCAN_ROWS) *
      (isRow ? config.cellH : 200);
    const rangeTop = top - overscanPxLocal;
    const rangeBottom = top + height + overscanPxLocal;
    const { first, last } = layoutParams
      ? gridVisibleLayoutRowRange(layoutParams, rangeTop, rangeBottom, sectionChunksRef.current)
      : findVisibleRowRange(rows, rangeTop, rangeBottom, rowHeight);

    if (!isScrubbing && lazyFetchEnabled && !loadingMore) {
      const flatIndex = layoutParams
        ? gridFlatIndexAtScrollTop(layoutParams, top, sectionChunksRef.current)
        : findFlatIndexAtScrollTop(rowsRef.current, sectionOffsetsRef.current, top);
      if (onEnsurePage) {
        const pageSize = LIBRARY_PAGE_SIZE;
        const overscan = 1;
        const firstPage = Math.max(0, Math.floor((flatIndex - overscan * pageSize) / pageSize));
        const lastPage = Math.floor((flatIndex + overscan * pageSize) / pageSize);
        for (let p = firstPage; p <= lastPage; p++) {
          void onEnsurePage(p);
        }
      } else if (onEnsureRange) {
        const overscan = LIBRARY_PAGE_SIZE;
        void onEnsureRange(
          Math.max(0, flatIndex - overscan),
          Math.min(totalCount, flatIndex + overscan + LIBRARY_PAGE_SIZE),
        );
      }
      const lastAnchor = lastEnsureAnchorRef.current;
      if (
        lastAnchor < 0 ||
        Math.abs(flatIndex - lastAnchor) >= EVICT_ANCHOR_STEP
      ) {
        lastEnsureAnchorRef.current = flatIndex;
        onEvictOutside?.(flatIndex);
      }
    }

    const prev = lastVisibleRowsRef.current;
    if (prev.first === first && prev.last === last) return;
    lastVisibleRowsRef.current = { first, last };
    setVisibleRowRange((range) =>
      range.first === first && range.last === last ? range : { first, last },
    );
  }, [
    layoutParams,
    rows,
    rowHeight,
    config.layout,
    config.cellH,
    viewport.height,
    onEnsureRange,
    onEnsurePage,
    onEvictOutside,
    loadingMore,
    lazyFetchEnabled,
    totalCount,
  ]);

  scheduleVisibleRangeUpdateRef.current = scheduleVisibleRangeUpdate;

  /** Restore scroll when layout/content grows without a session reset (e.g. lazy page load). */
  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el || pendingScrollIndexRef.current !== null) return;
    const saved = scrollTopRef.current;
    if (saved > 0 && el.scrollTop < saved - 2) {
      el.scrollTop = saved;
      scheduleVisibleRangeUpdate();
    }
  }, [loadedCount, contentHeight, scheduleVisibleRangeUpdate]);

  useLayoutEffect(() => {
    scheduleVisibleRangeUpdate();
  }, [viewport.height, rowHeight, columns, contentHeight, scheduleVisibleRangeUpdate]);

  const maxScroll = scrubberMaxScroll;
  const showScrubber = maxScroll > 0 && (scrubberMarkers.length > 0 || totalCount > 1);
  const scrubberThumbScrollTop = useMemo(() => {
    if (!useEstimatedScrubber || scrubberMaxScroll <= 0) return scrubberScrollTop;
    const flatIndex = layoutParams
      ? gridFlatIndexAtScrollTop(layoutParams, scrubberScrollTop, sectionChunks)
      : findFlatIndexAtScrollTop(rows, sectionOffsets, scrubberScrollTop);
    const ratio = flatIndex / Math.max(totalCount - 1, 1);
    return ratio * scrubberMaxScroll;
  }, [useEstimatedScrubber, scrubberMaxScroll, scrubberScrollTop, layoutParams, sectionChunks, rows, sectionOffsets, totalCount]);

  const isMobileViewport = isGridCompactWidth(viewport.width);
  const tileImageHeight = isMobileViewport ? 120 : TILE_IMAGE_HEIGHT;
  const effectiveScrollTop = scrollTopRef.current;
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

  const isMultiSelected = (photo: PhotoSummary) =>
    selectedIds?.has(resolveSelectionId(photo)) ?? false;

  const cellSelected = (photo: PhotoSummary) => {
    const selectionId = resolveSelectionId(photo);
    return selectedPhotoId === selectionId || isMultiSelected(photo);
  };

  const renderSelectionCheckbox = (photo: PhotoSummary, flatIndex: number) => {
    const checked = isMultiSelected(photo);
    return (
      <button
        type="button"
        className={`photo-select-check${checked ? ' checked' : ''}`}
        role="checkbox"
        aria-checked={checked}
        aria-label={`Select ${photo.name}`}
        onMouseDown={(e) => {
          if (e.button === 0) e.preventDefault();
        }}
        onClick={(e) => {
          e.stopPropagation();
          e.preventDefault();
          cancelPendingTap();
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
    <PhotoGridCell
      key={photo.id}
      photo={photo}
      flatIndex={flatIndex}
      style={style}
      thumbPriority={thumbPriority}
      extraClass={extraClass}
      selected={cellSelected(photo)}
      multiSelected={isMultiSelected(photo)}
      similarDistance={similarDistances?.get(photo.id)}
      showHoverLabel={config.showHoverLabel}
      variant="grid"
      touchPrimary={touchPrimary}
      onCellClick={handleCellClick}
      onCellDoubleClick={handleCellDoubleClick}
      onContextMenu={handleContextMenu}
      onPreview={onPreview}
      onOpen={onOpen}
      onSelectCheckbox={handleSelectCheckbox}
      onQuickEdit={onEdit}
      onOpenContextMenuFromAnchor={openContextMenuFromAnchor}
      pointerProps={photoContextPointerProps(photo, flatIndex)}
    />
  );

  const renderTileCell = (
    photo: PhotoSummary,
    flatIndex: number,
    style: React.CSSProperties,
    thumbPriority: boolean,
  ) => (
    <PhotoGridCell
      key={photo.id}
      photo={photo}
      flatIndex={flatIndex}
      style={style}
      thumbPriority={thumbPriority}
      selected={cellSelected(photo)}
      multiSelected={isMultiSelected(photo)}
      similarDistance={similarDistances?.get(photo.id)}
      showHoverLabel={false}
      tileImageHeight={tileImageHeight}
      variant="tile"
      touchPrimary={touchPrimary}
      onCellClick={handleCellClick}
      onCellDoubleClick={handleCellDoubleClick}
      onContextMenu={handleContextMenu}
      onPreview={onPreview}
      onOpen={onOpen}
      onSelectCheckbox={handleSelectCheckbox}
      pointerProps={photoContextPointerProps(photo, flatIndex)}
    />
  );

  const renderListRow = (photo: PhotoSummary, flatIndex: number, y: number, thumbPriority: boolean) => {
    const thumb = config.thumbSize ?? 20;
    return (
      <div
        key={photo.id}
        className={`photo-list-row${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo) ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={{ top: y, height: rowHeight, width: gridWidth }}
        onMouseDown={preventCellFocusScroll}
        onClick={(e) => handleCellClick(photo, flatIndex, e)}
        onDoubleClick={() => handleCellDoubleClick(photo.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPreview(photo.id, flatIndex);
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
          <ThumbImage
            photoId={photo.id}
            cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs}
            priority={thumbPriority ? 'visible' : 'overscan'}
            eager
          />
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
        className={`photo-details-row${cellSelected(photo) ? ' selected' : ''}${isMultiSelected(photo) ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={{ top: y, height: rowHeight, width: gridWidth }}
        onMouseDown={preventCellFocusScroll}
        onClick={(e) => handleCellClick(photo, flatIndex, e)}
        onDoubleClick={() => handleCellDoubleClick(photo.id)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') onPreview(photo.id, flatIndex);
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
            <ThumbImage
            photoId={photo.id}
            cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs}
            priority={thumbPriority ? 'visible' : 'overscan'}
            eager
          />
          </span>
          <span className="photo-list-name" title={photo.name}>
            {photo.name}
            {photo.hasEdits && <span className="edited-badge">●</span>}
          </span>
        </span>
        <span className="details-col details-col-date">
          {(() => {
            const ms = recordSortDateMs(photo);
            if (ms === null) return 'Unknown date';
            return formatDate(ms);
          })()}
        </span>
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
          <span className="details-col details-col-date">Date taken</span>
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
      {contextMenu && (
        <PhotoContextMenu
          state={contextMenu}
          selectedCount={contextMenu.scopedIds.length}
          getPhoto={getContextMenuPhoto}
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
                  const displayIds = normalizeLivePhotoSelectionIds(
                    contextMenu.scopedIds,
                    getContextMenuPhoto,
                  );
                  const startId =
                    normalizeLivePhotoSelectionIds(
                      [contextMenu.photo.id],
                      getContextMenuPhoto,
                    )[0] ?? contextMenu.photo.id;
                  onSlideshow(displayIds, startId);
                }
              : undefined
          }
          slideshowSelectionCount={
            contextMenu.scopedIds.length > 1 ? contextMenu.scopedIds.length : undefined
          }
          onAiAnalyze={
            onAiAnalyze && contextMenuAnalyzableIds(contextMenu.scopedIds).length > 0
              ? () =>
                  onAiAnalyze(
                    expandLivePhotoAnalyzeIds(contextMenu.scopedIds, getContextMenuPhoto),
                  )
              : undefined
          }
          aiAnalyzeSelectionCount={(() => {
            const n = contextMenuAnalyzableIds(contextMenu.scopedIds).length;
            return n > 1 ? n : undefined;
          })()}
          onRepair={onRepair}
          onStraighten={
            onStraighten && contextMenuStraightenableIds(contextMenu.scopedIds).length > 0
              ? () =>
                  onStraighten(contextMenuStraightenableIds(contextMenu.scopedIds))
              : undefined
          }
          onRestoreStraighten={
            onRestoreStraighten && contextMenu.scopedIds.length === 1
              ? () => {
                  const displayId =
                    normalizeLivePhotoSelectionIds(
                      [contextMenu.scopedIds[0]!],
                      getContextMenuPhoto,
                    )[0] ?? contextMenu.scopedIds[0]!;
                  onRestoreStraighten(displayId);
                }
              : undefined
          }
          straightenSelectionCount={(() => {
            const n = contextMenuStraightenableIds(contextMenu.scopedIds).length;
            return n > 1 ? n : undefined;
          })()}
          onSendToFolder={
            onSendToFolder
              ? () => {
                  onSendToFolder(
                    normalizeLivePhotoSelectionIds(contextMenu.scopedIds, getContextMenuPhoto),
                  );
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
    {(loadingMore ||
      (lazyFetchEnabled && (onEnsureRange || onEnsurePage) && loadedCount < layoutTotalCount)) && (
      <div className="grid-load-more" aria-live="polite">
        {loadingMore
          ? 'Loading more photos…'
          : loadedCount < layoutTotalCount
            ? `Showing ${loadedCount.toLocaleString()} of ${layoutTotalCount.toLocaleString()}`
            : null}
      </div>
    )}
    {showScrubber && (
      <ScrollScrubber
        markers={scrubberMarkers}
        contentHeight={scrubberContentHeight}
        scrollTop={scrubberThumbScrollTop}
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
