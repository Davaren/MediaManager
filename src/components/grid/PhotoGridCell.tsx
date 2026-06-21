import { memo } from 'react';
import { effectiveMediaKind, isPlayableMedia } from '../../shared/mediaKind';
import type { PhotoSummary } from '../../shared/types';
import { formatDuration } from '../../format';
import ThumbImage from './ThumbImage';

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

export interface PhotoGridCellProps {
  photo: PhotoSummary;
  flatIndex: number;
  style: React.CSSProperties;
  thumbPriority: boolean;
  extraClass?: string;
  selected: boolean;
  multiSelected: boolean;
  similarDistance?: number;
  showHoverLabel: boolean;
  tileImageHeight?: number;
  variant: 'grid' | 'tile';
  touchPrimary: boolean;
  onCellClick: (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => void;
  onCellDoubleClick: (photoId: string) => void;
  onContextMenu: (photo: PhotoSummary, flatIndex: number, e: React.MouseEvent) => void;
  onPreview: (photoId: string, flatIndex?: number) => void;
  onOpen: (photoId: string) => void;
  onSelectCheckbox: (photo: PhotoSummary, flatIndex: number) => void;
  onQuickEdit?: (photo: PhotoSummary) => void;
  onOpenContextMenuFromAnchor?: (
    photo: PhotoSummary,
    flatIndex: number,
    anchor: HTMLElement,
  ) => void;
  pointerProps?: React.HTMLAttributes<HTMLDivElement>;
}

function PhotoGridCellInner({
  photo,
  flatIndex,
  style,
  thumbPriority,
  extraClass = '',
  selected,
  multiSelected,
  similarDistance,
  showHoverLabel,
  tileImageHeight,
  variant,
  touchPrimary,
  onCellClick,
  onCellDoubleClick,
  onContextMenu,
  onPreview,
  onOpen,
  onSelectCheckbox,
  onQuickEdit,
  onOpenContextMenuFromAnchor,
  pointerProps,
}: PhotoGridCellProps) {
  const isPlayable = isPlayableMedia(photo);
  const showHoverActions = variant === 'grid' && !touchPrimary;
  const selectionCheckbox = (
    <button
      type="button"
      className={`photo-select-check${multiSelected ? ' checked' : ''}`}
      role="checkbox"
      aria-checked={multiSelected}
      aria-label={`Select ${photo.name}`}
      onClick={(e) => {
        e.stopPropagation();
        e.preventDefault();
        onSelectCheckbox(photo, flatIndex);
      }}
    >
      {multiSelected ? '✓' : ''}
    </button>
  );

  const similarBadge =
    similarDistance !== undefined ? (
      <span className="similar-distance-badge" title="Visual similarity (lower = closer)">
        ~{similarDistance}
      </span>
    ) : null;

  const messageBadge =
    photo.backupSource === 'messages' ? (
      <span className="message-badge" title="From text messages">
        💬
      </span>
    ) : null;

  const keyHandlers = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') onPreview(photo.id, flatIndex);
    else if (e.key === ' ') {
      e.preventDefault();
      onOpen(photo.id);
    }
  };

  const preventFocusScroll = (e: React.MouseEvent) => {
    if (e.button === 0) e.preventDefault();
  };

  if (variant === 'tile') {
    return (
      <div
        className={`photo-cell photo-cell-tile${selected ? ' selected' : ''}${multiSelected ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={style}
        onMouseDown={preventFocusScroll}
        onClick={(e) => onCellClick(photo, flatIndex, e)}
        onDoubleClick={() => onCellDoubleClick(photo.id)}
        onKeyDown={keyHandlers}
        onContextMenu={(e) => onContextMenu(photo, flatIndex, e)}
        {...pointerProps}
      >
        <div className="tile-thumb-wrap" style={{ height: tileImageHeight }}>
          {selectionCheckbox}
          <ThumbImage
            photoId={photo.id}
            cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs}
            priority={thumbPriority ? 'visible' : 'overscan'}
            eager
          />
          {similarBadge}
          {mediaBadge(photo)}
          {messageBadge}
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
  }

  return (
    <div
      className={`photo-cell${selected ? ' selected' : ''}${multiSelected ? ' multi-selected' : ''}${extraClass}`}
      role="button"
      tabIndex={0}
      aria-label={photo.name}
      style={style}
      onMouseDown={preventFocusScroll}
      onClick={(e) => onCellClick(photo, flatIndex, e)}
      onDoubleClick={() => onCellDoubleClick(photo.id)}
      onKeyDown={keyHandlers}
      onContextMenu={(e) => onContextMenu(photo, flatIndex, e)}
      {...pointerProps}
    >
      {selectionCheckbox}
      <ThumbImage
        photoId={photo.id}
        cacheVersion={photo.editUpdatedAt ?? photo.mtimeMs}
        priority={thumbPriority ? 'visible' : 'overscan'}
        eager
      />
      {similarBadge}
      {mediaBadge(photo)}
      {messageBadge}
      {showHoverLabel && (
        <span className="photo-label">
          {photo.name}
          {photo.hasEdits && <span className="edited-badge">●</span>}
        </span>
      )}
      {showHoverActions && (
        <div className="photo-cell-actions" role="toolbar" aria-label={`Actions for ${photo.name}`}>
          <button
            type="button"
            className="photo-cell-action icon-button"
            aria-label="Preview"
            title="Preview"
            onClick={(e) => {
              e.stopPropagation();
              onPreview(photo.id, flatIndex);
            }}
          >
            👁
          </button>
          {!isPlayable && onQuickEdit ? (
            <button
              type="button"
              className="photo-cell-action icon-button"
              aria-label="Edit"
              title="Edit"
              onClick={(e) => {
                e.stopPropagation();
                onQuickEdit(photo);
              }}
            >
              ✎
            </button>
          ) : null}
          {onOpenContextMenuFromAnchor ? (
            <button
              type="button"
              className="photo-cell-action icon-button"
              aria-label="More actions"
              title="More actions"
              onClick={(e) => {
                e.stopPropagation();
                onOpenContextMenuFromAnchor(photo, flatIndex, e.currentTarget);
              }}
            >
              ⋯
            </button>
          ) : null}
        </div>
      )}
    </div>
  );
}

export const PhotoGridCell = memo(PhotoGridCellInner, (prev, next) =>
  prev.photo.id === next.photo.id &&
  prev.photo.editUpdatedAt === next.photo.editUpdatedAt &&
  prev.photo.mtimeMs === next.photo.mtimeMs &&
  prev.flatIndex === next.flatIndex &&
  prev.selected === next.selected &&
  prev.multiSelected === next.multiSelected &&
  prev.similarDistance === next.similarDistance &&
  prev.thumbPriority === next.thumbPriority &&
  prev.showHoverLabel === next.showHoverLabel &&
  prev.variant === next.variant &&
  prev.touchPrimary === next.touchPrimary &&
  prev.extraClass === next.extraClass &&
  prev.tileImageHeight === next.tileImageHeight &&
  prev.onQuickEdit === next.onQuickEdit &&
  prev.onOpenContextMenuFromAnchor === next.onOpenContextMenuFromAnchor &&
  prev.style.top === next.style.top &&
  prev.style.left === next.style.left &&
  prev.style.width === next.style.width &&
  prev.style.height === next.style.height,
);
