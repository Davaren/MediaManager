import { memo } from 'react';
import { effectiveMediaKind } from '../../shared/mediaKind';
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
  onPreview: (photoId: string) => void;
  onOpen: (photoId: string) => void;
  onSelectCheckbox: (photo: PhotoSummary, flatIndex: number) => void;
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
  onCellClick,
  onCellDoubleClick,
  onContextMenu,
  onPreview,
  onOpen,
  onSelectCheckbox,
  pointerProps,
}: PhotoGridCellProps) {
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
    if (e.key === 'Enter') onPreview(photo.id);
    else if (e.key === ' ') {
      e.preventDefault();
      onOpen(photo.id);
    }
  };

  if (variant === 'tile') {
    return (
      <div
        className={`photo-cell photo-cell-tile${selected ? ' selected' : ''}${multiSelected ? ' multi-selected' : ''}`}
        role="button"
        tabIndex={0}
        aria-label={photo.name}
        style={style}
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
  prev.extraClass === next.extraClass &&
  prev.tileImageHeight === next.tileImageHeight &&
  prev.style.top === next.style.top &&
  prev.style.left === next.style.left &&
  prev.style.width === next.style.width &&
  prev.style.height === next.style.height,
);
