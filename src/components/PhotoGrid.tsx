import { memo, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { formatBytes, formatDate, formatDuration } from '../format';
import { thumbUrl } from '../mediaUrls';
import { effectiveMediaKind } from '../shared/mediaKind';
import { resolveDateTakenMs } from '../shared/photoDate';
import type { PhotoSection, PhotoSummary } from '../shared/types';
import { getViewConfig, type LibraryViewMode } from '../shared/viewMode';
import PhotoContextMenu, { type PhotoContextMenuState } from './PhotoContextMenu';
import ScrollScrubber, { type ScrubberMarker } from './ScrollScrubber';

const PADDING = 20;
const SECTION_HEADER_HEIGHT = 44;
const OVERSCAN_ROWS = 4;
const SCRUB_OVERSCAN_ROWS = 1;
const LOADED_THUMB_LIMIT = 800;
const TILE_IMAGE_HEIGHT = 160;

interface Props {
  sections: PhotoSection[];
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
  onDeleteSelected?: (photoIds: string[]) => void;
  onSlideshow?: (photoIds: string[], startAtId: string) => void;
  onViewInMessages?: (link: import('../shared/types').PhoneMessageLink) => void;
  onDownloadBackup?: (photoIds: string[]) => void;
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean;
  isDeletablePhoto?: (photo: PhotoSummary) => boolean;
  hasMore?: boolean;
  loadingMore?: boolean;
  onLoadMore?: () => void;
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

function photoTypeLabel(photo: PhotoSummary): string {
  return photo.ext.replace(/^\./, '').toUpperCase() || photo.kind.toUpperCase();
}

function mediaBadge(photo: PhotoSummary): React.ReactNode {
  const kind = effectiveMediaKind(photo);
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

/** Thumbs stay in browser cache, but virtual scroll remounts <img> nodes — track loaded ids to skip the fade-in. */
const loadedThumbIds = new Map<string, true>();

function markThumbLoaded(photoId: string): void {
  if (loadedThumbIds.has(photoId)) {
    loadedThumbIds.delete(photoId);
  }
  loadedThumbIds.set(photoId, true);
  while (loadedThumbIds.size > LOADED_THUMB_LIMIT) {
    const oldest = loadedThumbIds.keys().next().value;
    if (oldest === undefined) break;
    loadedThumbIds.delete(oldest);
  }
}

function clearThumbLoaded(photoId: string): void {
  loadedThumbIds.delete(photoId);
}

const Thumb = memo(function Thumb({
  photoId,
  className,
  style,
  priority = false,
}: {
  photoId: string;
  className?: string;
  style?: React.CSSProperties;
  priority?: boolean;
}) {
  const imgRef = useRef<HTMLImageElement>(null);
  const [retry, setRetry] = useState(0);
  const alreadyLoaded = loadedThumbIds.has(photoId);

  useLayoutEffect(() => {
    const img = imgRef.current;
    if (img?.complete && img.naturalWidth > 0) {
      img.classList.add('loaded');
      markThumbLoaded(photoId);
    }
  }, [photoId, retry]);

  useEffect(() => {
    return () => {
      const img = imgRef.current;
      if (!img) return;
      img.removeAttribute('src');
      img.src = '';
    };
  }, [photoId]);

  return (
    <img
      ref={imgRef}
      key={retry}
      src={thumbUrl(photoId)}
      alt=""
      className={alreadyLoaded ? `${className ?? ''} loaded`.trim() : className}
      style={style}
      draggable={false}
      decoding="async"
      loading={priority ? 'eager' : 'lazy'}
      fetchPriority={priority ? 'high' : 'low'}
      onLoad={(e) => {
        e.currentTarget.classList.add('loaded');
        markThumbLoaded(photoId);
      }}
      onError={() => {
        clearThumbLoaded(photoId);
        if (retry < 2) setRetry((n) => n + 1);
      }}
    />
  );
});

const CLICK_DELAY_MS = 250;

export default function PhotoGrid({
  sections,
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
  onDeleteSelected,
  onSlideshow,
  onViewInMessages,
  onDownloadBackup,
  isDownloadablePhoto,
  isDeletablePhoto,
  hasMore = false,
  loadingMore = false,
  onLoadMore,
}: Props) {
  const config = getViewConfig(viewMode);
  const viewportRef = useRef<HTMLDivElement>(null);
  const clickTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const scrollTopRef = useRef(0);
  const scrollRafRef = useRef<number | null>(null);
  const lastVisibleRowsRef = useRef({ first: -1, last: -1 });
  const rowsRef = useRef<LayoutRow[]>([]);
  const [scrollTop, setScrollTop] = useState(0);
  const [scrubbing, setScrubbing] = useState(false);
  const [viewport, setViewport] = useState({ width: 0, height: 0 });
  const [contextMenu, setContextMenu] = useState<PhotoContextMenuState | null>(null);
  const scheduleVisibleRangeUpdateRef = useRef<() => void>(() => {});
  const loadMoreRequestedRef = useRef(false);

  const handleScroll = useCallback(() => {
    const el = viewportRef.current;
    if (!el) return;
    scrollTopRef.current = el.scrollTop;
    if (hasMore && onLoadMore && !loadingMore && !loadMoreRequestedRef.current) {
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
  }, [hasMore, onLoadMore, loadingMore]);

  const scrollTo = useCallback((top: number) => {
    const el = viewportRef.current;
    if (!el) return;
    const clamped = Math.max(0, Math.min(top, el.scrollHeight - el.clientHeight));
    el.scrollTop = clamped;
    scrollTopRef.current = clamped;
    lastVisibleRowsRef.current = { first: -1, last: -1 };
    setScrollTop(clamped);
  }, []);

  const handleCellClick = (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
    const ctrl = e.ctrlKey || e.metaKey;
    const shift = e.shiftKey;

    if (ctrl || shift) {
      onSelect?.(photo, flatIndex, { ctrl, shift });
      return;
    }

    if (clickTimerRef.current) clearTimeout(clickTimerRef.current);
    clickTimerRef.current = setTimeout(() => {
      onSelect?.(photo, flatIndex, { ctrl: false, shift: false });
      clickTimerRef.current = null;
    }, CLICK_DELAY_MS);
  };

  const handleCellDoubleClick = (photoId: string) => {
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    onOpen(photoId);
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

  const handleContextMenu = (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (clickTimerRef.current) {
      clearTimeout(clickTimerRef.current);
      clickTimerRef.current = null;
    }
    const scopedIds = resolveContextMenuScopedIds(photo.id);
    if (!selectedIds?.has(photo.id)) {
      onSelect?.(photo, flatIndex, { ctrl: false, shift: false, replace: true });
    }
    setContextMenu({ photo, flatIndex, x: e.clientX, y: e.clientY, scopedIds });
  };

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

  const showHeaders = sections.length > 1 || (sections.length === 1 && sections[0].title !== '');
  const detailsHeaderH = config.layout === 'details' ? (config.headerH ?? 32) : 0;

  const photoById = useMemo(() => {
    const map = new Map<string, PhotoSummary>();
    for (const section of sections) {
      for (const photo of section.photos) map.set(photo.id, photo);
    }
    return map;
  }, [sections]);

  const contextMenuBackupIds = useCallback(
    (scopedIds: string[]) =>
      scopedIds.filter((id) => {
        const photo = photoById.get(id);
        if (!photo) return false;
        return isDownloadablePhoto ? isDownloadablePhoto(photo) : !!photo.fromBackup;
      }),
    [photoById, isDownloadablePhoto],
  );

  const contextMenuAnalyzableIds = useCallback(
    (scopedIds: string[]) =>
      scopedIds.filter((id) => {
        const photo = photoById.get(id);
        return photo != null && effectiveMediaKind(photo) === 'photo';
      }),
    [photoById],
  );

  const contextMenuDeletableIds = useCallback(
    (scopedIds: string[]) =>
      scopedIds.filter((id) => {
        const photo = photoById.get(id);
        if (!photo) return false;
        return isDeletablePhoto ? isDeletablePhoto(photo) : true;
      }),
    [photoById, isDeletablePhoto],
  );

  const contextMenuCopyOnly = useCallback(
    (scopedIds: string[]) => {
      if (scopedIds.length === 0) return false;
      return scopedIds.every((id) => {
        const photo = photoById.get(id);
        return !!photo && (isDeletablePhoto ? !isDeletablePhoto(photo) : false);
      });
    },
    [photoById, isDeletablePhoto],
  );

  const { rows, contentHeight, sectionOffsets } = useMemo(() => {
    const layout: LayoutRow[] = [];
    const offsets: number[] = [];
    let y = PADDING + detailsHeaderH;
    let flatOffset = 0;
    for (let si = 0; si < sections.length; si++) {
      const section = sections[si];
      offsets[si] = flatOffset;
      if (showHeaders) {
        layout.push({ type: 'header', title: section.title, count: section.photos.length, y });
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
        y += rowHeight + GAP;
      }
      flatOffset += section.photos.length;
      if (showHeaders) y += 8;
    }
    return {
      rows: layout,
      contentHeight: Math.max(y - GAP + PADDING, viewport.height),
      sectionOffsets: offsets,
    };
  }, [sections, columns, showHeaders, rowHeight, GAP, detailsHeaderH, viewport.height]);

  rowsRef.current = rows;

  const scheduleVisibleRangeUpdate = useCallback(() => {
    const top = scrollTopRef.current;
    const height = viewportRef.current?.clientHeight ?? viewport.height;
    const isRow = config.layout === 'list' || config.layout === 'details';
    const overscanPxLocal =
      (scrubbing ? SCRUB_OVERSCAN_ROWS : height < 768 ? 2 : OVERSCAN_ROWS) *
      (isRow ? config.cellH : 200);
    const rangeTop = top - overscanPxLocal;
    const rangeBottom = top + height + overscanPxLocal;
    let first = rows.length;
    let last = -1;
    for (let i = 0; i < rows.length; i++) {
      const row = rows[i]!;
      const rowH = row.type === 'header' ? SECTION_HEADER_HEIGHT : rowHeight;
      if (row.y + rowH >= rangeTop && row.y <= rangeBottom) {
        if (i < first) first = i;
        if (i > last) last = i;
      }
    }
    if (last < 0) {
      first = 0;
      last = 0;
    }
    const prev = lastVisibleRowsRef.current;
    if (prev.first === first && prev.last === last) return;
    lastVisibleRowsRef.current = { first, last };
    setScrollTop(top);
  }, [rows, rowHeight, scrubbing, config.layout, config.cellH, viewport.height]);

  scheduleVisibleRangeUpdateRef.current = scheduleVisibleRangeUpdate;

  const scrubberMarkers = useMemo((): ScrubberMarker[] => {
    const markers: ScrubberMarker[] = [];
    if (showHeaders) {
      for (const row of rows) {
        if (row.type === 'header') markers.push({ y: row.y, label: row.title });
      }
      return markers;
    }
    let lastLabel = '';
    for (const row of rows) {
      if (row.type !== 'photos') continue;
      const photo = sections[row.sectionIndex].photos[row.startIndex];
      const label = photoDateLabel(photo);
      if (label !== lastLabel) {
        markers.push({ y: row.y, label });
        lastLabel = label;
      }
    }
    return markers;
  }, [rows, sections, showHeaders]);

  const maxScroll = Math.max(contentHeight - viewport.height, 0);
  const showScrubber = maxScroll > 0 && scrubberMarkers.length > 0;

  const isMobileViewport = viewport.width < 768;
  const overscanRows = scrubbing ? SCRUB_OVERSCAN_ROWS : isMobileViewport ? 2 : OVERSCAN_ROWS;
  const tileImageHeight = isMobileViewport ? 120 : TILE_IMAGE_HEIGHT;
  const overscanPx =
    overscanRows * (config.layout === 'list' || config.layout === 'details' ? config.cellH : 200);
  const effectiveScrollTop = scrollTop;
  const visibleRange = {
    top: effectiveScrollTop - overscanPx,
    bottom: effectiveScrollTop + viewport.height + overscanPx,
  };

  const visible = rows.filter((row) => {
    const height = row.type === 'header' ? SECTION_HEADER_HEIGHT : rowHeight;
    return row.y + height >= visibleRange.top && row.y <= visibleRange.bottom;
  });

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
    >
      {renderSelectionCheckbox(photo, flatIndex)}
      <Thumb photoId={photo.id} priority={thumbPriority} />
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
    >
      <div className="tile-thumb-wrap" style={{ height: tileImageHeight }}>
        {renderSelectionCheckbox(photo, flatIndex)}
        <Thumb photoId={photo.id} priority={thumbPriority} />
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
      >
        <span className="photo-list-thumb" style={{ width: thumb, height: thumb }}>
          {renderSelectionCheckbox(photo, flatIndex)}
          <Thumb photoId={photo.id} priority={thumbPriority} />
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
      >
        <span className="details-col details-col-name">
          <span className="photo-list-thumb" style={{ width: thumb, height: thumb }}>
            {renderSelectionCheckbox(photo, flatIndex)}
            <Thumb photoId={photo.id} priority={thumbPriority} />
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
          const section = sections[row.sectionIndex];
          const baseFlat = sectionOffsets[row.sectionIndex] + row.startIndex;
          const photos = section.photos.slice(row.startIndex, row.startIndex + row.count);
          const thumbPriority = isRowPriority(row.y, rowHeight);
          if (config.layout === 'list') {
            return photos.map((photo, col) =>
              renderListRow(photo, baseFlat + col, row.y, thumbPriority),
            );
          }
          if (config.layout === 'details') {
            return photos.map((photo, col) =>
              renderDetailsRow(photo, baseFlat + col, row.y, thumbPriority),
            );
          }
          return photos.map((photo, col) => {
            const style = {
              top: row.y,
              left: col * (CELL + GAP),
              width: CELL,
              height: config.layout === 'tiles' ? config.cellH : CELL,
            };
            return config.layout === 'tiles'
              ? renderTileCell(photo, baseFlat + col, style, thumbPriority)
              : renderGridCell(photo, baseFlat + col, style, thumbPriority);
          });
        })}
      </div>
      {(loadingMore || hasMore) && (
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
        contentHeight={contentHeight}
        scrollTop={scrollTop}
        maxScroll={maxScroll}
        viewportHeight={viewport.height}
        onScrollTo={scrollTo}
        onScrubbingChange={setScrubbing}
      />
    )}
    </div>
  );
}
