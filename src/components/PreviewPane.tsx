import { useEffect, useState } from 'react';
import { api } from '../api';
import { formatBytes, formatDate, formatDuration } from '../format';
import { useImageZoomPan } from '../hooks/useImageZoomPan';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import { effectiveMediaKind, isPlayableMedia } from '../shared/mediaKind';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import MetadataEditor from './MetadataEditor';
import FaceOverlay from './FaceOverlay';
import MessageSourceActions from './MessageSourceActions';
import PhotoActionBar from './PhotoActionBar';
import { DEFAULT_SLIDESHOW_SECONDS, SLIDESHOW_INTERVALS } from '../shared/slideshow';

interface Props {
  photo: PhotoSummary;
  index: number;
  total: number;
  photoIds: string[];
  onNavigate: (photoId: string) => void;
  onOpenFullscreen: () => void;
  onStartSlideshow?: (slideshowSeconds: number) => void;
  onClose: () => void;
  onEdit: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  similarLoading?: boolean;
  onMetadataSaved?: () => void;
  onFacesChanged?: () => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescanLocation?: (locationId: string) => void;
  onDownload?: (photoIds: string[]) => void;
}

export default function PreviewPane({
  photo,
  index,
  total,
  photoIds,
  onNavigate,
  onOpenFullscreen,
  onStartSlideshow,
  onClose,
  onEdit,
  onShowSimilar,
  similarLoading,
  onMetadataSaved,
  onFacesChanged,
  onViewInMessages,
  onRescanLocation,
  onDownload,
}: Props) {
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [slideshowSeconds, setSlideshowSeconds] = useState(DEFAULT_SLIDESHOW_SECONDS);
  const [tagMode, setTagMode] = useState(false);
  const { zoom, resetView, onWheel, onMouseDown, onMouseMove, onMouseUp, onMouseLeave, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, onDoubleClick, transformStyle, stageCursor } =
    useImageZoomPan();
  const isPlayable = isPlayableMedia(photo);
  const isVideo = effectiveMediaKind(photo) === 'video';
  const isAudio = effectiveMediaKind(photo) === 'audio';
  const canSlideshow = total > 1;

  useEffect(() => {
    void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
  }, [photo.id]);

  useEffect(() => {
    setPlaybackFailed(false);
    resetView();
    setTagMode(false);
  }, [photo.id, resetView]);

  return (
    <aside className="preview-pane">
      <div className="preview-header">
        <span className="preview-filename" title={photo.metadata?.caption ?? photo.name}>
          {photo.metadata?.caption ?? photo.name}
          {photo.hasEdits && <span className="edited-badge">Edited</span>}
        </span>
        <div className="preview-header-actions">
          <button
            className="icon-button"
            title="Full screen"
            aria-label="Full screen"
            onClick={onOpenFullscreen}
          >
            ⛶
          </button>
          <button className="icon-button" title="Close preview" aria-label="Close preview" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      <div className="preview-body">
        <div
          className={`preview-stage${isPlayable ? ' preview-stage--media' : ''}${isAudio ? ' preview-stage--audio' : ''}${tagMode ? ' preview-stage--tagging' : ''}`}
          onWheel={!isPlayable && !tagMode ? onWheel : undefined}
          onMouseDown={!isPlayable && !tagMode ? onMouseDown : undefined}
          onMouseMove={!isPlayable && !tagMode ? onMouseMove : undefined}
          onMouseUp={!isPlayable && !tagMode ? onMouseUp : undefined}
          onMouseLeave={!isPlayable && !tagMode ? onMouseLeave : undefined}
          onTouchStart={!isPlayable && !tagMode ? onTouchStart : undefined}
          onTouchMove={!isPlayable && !tagMode ? onTouchMove : undefined}
          onTouchEnd={!isPlayable && !tagMode ? onTouchEnd : undefined}
          onTouchCancel={!isPlayable && !tagMode ? onTouchCancel : undefined}
          onDoubleClick={!isPlayable && !tagMode ? onDoubleClick : undefined}
          style={!isPlayable && !tagMode ? { cursor: stageCursor } : undefined}
          title={isPlayable ? undefined : tagMode ? 'Drag a box around a face' : 'Scroll to zoom · drag when zoomed · double-click to zoom'}
        >
          {isVideo ? (
            playbackFailed ? (
              <div className="preview-video-fallback">
                <p>Can't play this video here.</p>
                {supportsOpenExternal() && (
                  <button className="button-secondary" onClick={() => api.openPhotoExternal(photo.id)}>
                    Open in default player
                  </button>
                )}
              </div>
            ) : (
              <div className="preview-video-wrap">
                <video
                  key={photo.id}
                  src={mediaUrl(photo.id)}
                  controls
                  playsInline
                  preload="metadata"
                  onError={() => setPlaybackFailed(true)}
                />
              </div>
            )
          ) : isAudio ? (
            playbackFailed ? (
              <div className="preview-video-fallback">
                <p>Can't play this track here.</p>
                {supportsOpenExternal() && (
                  <button className="button-secondary" onClick={() => api.openPhotoExternal(photo.id)}>
                    Open in default player
                  </button>
                )}
              </div>
            ) : (
              <div className="preview-audio-wrap">
                <audio
                  key={photo.id}
                  src={mediaUrl(photo.id)}
                  controls
                  preload="metadata"
                  onError={() => setPlaybackFailed(true)}
                />
              </div>
            )
          ) : (
            <div className="preview-image-wrap" style={transformStyle}>
              <img key={photo.id} src={mediaUrl(photo.id)} alt={photo.name} draggable={false} />
              <FaceOverlay
                photoId={photo.id}
                tagMode={tagMode}
                onTagModeChange={setTagMode}
                onNamed={onFacesChanged}
              />
            </div>
          )}
        </div>

        <div className="preview-meta">
          <dl>
            <dt>Size</dt>
            <dd>{formatBytes(photo.size)}</dd>
            {photo.durationMs !== undefined && (
              <>
                <dt>Duration</dt>
                <dd>{formatDuration(photo.durationMs)}</dd>
              </>
            )}
            <dt>Modified</dt>
            <dd>{formatDate(photo.mtimeMs)}</dd>
            {photoPath && (
              <>
                <dt>Location</dt>
                <dd title={photoPath}>{photoPath}</dd>
              </>
            )}
          </dl>
          <MessageSourceActions
            photo={photo}
            onViewInMessages={onViewInMessages}
            onRescan={onRescanLocation}
          />
        </div>

        {photo.analysis && (photo.analysis.personNames.length > 0 || photo.analysis.sceneTags.length > 0) && (
          <div className="preview-ai-chips">
            {photo.analysis.personNames.map((name) => (
              <span key={name} className="tag-chip tag-chip--person">
                {name}
              </span>
            ))}
            {photo.analysis.sceneTags.map((tag) => (
              <span key={tag} className="tag-chip tag-chip--scene">
                {tag}
              </span>
            ))}
          </div>
        )}

        <MetadataEditor
          photoId={photo.id}
          initial={photo.metadata}
          onSaved={onMetadataSaved}
        />
      </div>

      <footer className="preview-footer">
        <div className="preview-footer-nav">
          <div className="preview-nav-cluster">
            <button
              type="button"
              className="preview-nav-btn"
              disabled={index === 0}
              aria-label="Previous photo"
              onClick={() => onNavigate(photoIds[index - 1])}
            >
              ‹
            </button>
            {canSlideshow && onStartSlideshow && (
              <button
                type="button"
                className="preview-nav-btn preview-slideshow-toggle"
                title="Start slideshow in full screen"
                aria-label="Start slideshow in full screen"
                onClick={() => onStartSlideshow(slideshowSeconds)}
              >
                ▶
              </button>
            )}
            <span className="preview-position">
              {index + 1} / {total}
              {!isPlayable && zoom > 1 && <span className="preview-zoom-hint">{Math.round(zoom * 100)}%</span>}
            </span>
            <button
              type="button"
              className="preview-nav-btn"
              disabled={index >= total - 1}
              aria-label="Next photo"
              onClick={() => onNavigate(photoIds[index + 1])}
            >
              ›
            </button>
          </div>
          {canSlideshow && (
            <label className="preview-slideshow-interval">
              <span>Every</span>
              <select
                value={slideshowSeconds}
                onChange={(e) => setSlideshowSeconds(Number(e.target.value))}
                aria-label="Slideshow interval"
              >
                {SLIDESHOW_INTERVALS.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds}s
                  </option>
                ))}
              </select>
            </label>
          )}
        </div>
        <div className="preview-footer-actions">
          <PhotoActionBar
            photo={photo}
            isPlayable={isPlayable}
            surface="preview"
            similarLoading={similarLoading}
            tagMode={tagMode}
            onToggleTag={() => setTagMode((v) => !v)}
            handlers={{
              onEdit,
              onShowSimilar,
              onDownload: photo.fromBackup && onDownload ? () => onDownload([photo.id]) : undefined,
            }}
          />
        </div>
      </footer>
    </aside>
  );
}
