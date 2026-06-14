import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatBytes, formatDate, formatDuration } from '../format';
import { useImageZoomPan } from '../hooks/useImageZoomPan';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import { effectiveMediaKind, isPlayableMedia } from '../shared/mediaKind';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import FaceOverlay from './FaceOverlay';
import MessageSourceActions from './MessageSourceActions';
import PhotoActionBar from './PhotoActionBar';
import { ToolbarSeparator } from './ui/Toolbar';
import { useSlideshowAdvance } from '../hooks/useSlideshowAdvance';
import { shouldIgnoreAppShortcuts } from '../keyboard';
import { DEFAULT_SLIDESHOW_SECONDS, SLIDESHOW_INTERVALS } from '../shared/slideshow';

interface Props {
  photoIds: string[];
  photoId: string;
  photosById: Map<string, PhotoSummary>;
  onNavigate: (photoId: string) => void;
  onClose: () => void;
  onEdit: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  similarLoading?: boolean;
  onFacesChanged?: () => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescanLocation?: (locationId: string) => void;
  onDownload?: (photoIds: string[]) => void;
  autoStartSlideshow?: boolean;
  onSlideshowStarted?: () => void;
  initialSlideshowSeconds?: number;
  highlightFaceIds?: string[];
}

export default function Lightbox({
  photoIds,
  photoId,
  photosById,
  onNavigate,
  onClose,
  onEdit,
  onShowSimilar,
  similarLoading,
  onFacesChanged,
  onViewInMessages,
  onRescanLocation,
  onDownload,
  autoStartSlideshow,
  onSlideshowStarted,
  initialSlideshowSeconds = DEFAULT_SLIDESHOW_SECONDS,
  highlightFaceIds,
}: Props) {
  const photo = photosById.get(photoId);
  const index = photoIds.indexOf(photoId);
  const canSlideshow = photoIds.length > 1;
  const [showInfo, setShowInfo] = useState(false);
  const [hasEdits, setHasEdits] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const { zoom, resetView, onWheel, onMouseDown, onMouseMove, onMouseUp, onMouseLeave, onTouchStart, onTouchMove, onTouchEnd, onTouchCancel, onDoubleClick, transformStyle, stageCursor } =
    useImageZoomPan();
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [slideshowActive, setSlideshowActive] = useState(autoStartSlideshow ?? false);
  const [slideshowSeconds, setSlideshowSeconds] = useState(initialSlideshowSeconds);
  const autoAdvanceRef = useRef(false);
  const prevPhotoIdRef = useRef(photoId);
  const isPlayable = photo ? isPlayableMedia(photo) : false;
  const isVideo = photo ? effectiveMediaKind(photo) === 'video' : false;
  const isAudio = photo ? effectiveMediaKind(photo) === 'audio' : false;

  const goTo = useCallback(
    (i: number, manual = false) => {
      if (manual) setSlideshowActive(false);
      if (i >= 0 && i < photoIds.length) {
        resetView();
        setPlaybackFailed(false);
        onNavigate(photoIds[i]);
      }
    },
    [photoIds, onNavigate, resetView],
  );

  useEffect(() => {
    setSlideshowSeconds(initialSlideshowSeconds);
  }, [initialSlideshowSeconds]);

  useEffect(() => {
    if (photo && effectiveMediaKind(photo) === 'photo') {
      api.hasEdits(photo.id).then(setHasEdits);
    } else {
      setHasEdits(false);
    }
  }, [photo?.id, photo?.kind]);

  useEffect(() => {
    setPlaybackFailed(false);
  }, [photoId]);

  useEffect(() => {
    if (prevPhotoIdRef.current === photoId) return;
    prevPhotoIdRef.current = photoId;
    if (!autoAdvanceRef.current) setSlideshowActive(false);
    autoAdvanceRef.current = false;
  }, [photoId]);

  useEffect(() => {
    if (!canSlideshow) setSlideshowActive(false);
  }, [canSlideshow]);

  useEffect(() => {
    if (!autoStartSlideshow || !canSlideshow) return;
    setSlideshowActive(true);
    onSlideshowStarted?.();
  }, [autoStartSlideshow, canSlideshow, onSlideshowStarted]);

  const advanceSlideshow = useCallback(() => {
    autoAdvanceRef.current = true;
    const nextIndex = index < photoIds.length - 1 ? index + 1 : 0;
    goTo(nextIndex);
  }, [index, photoIds.length, goTo]);

  const { mediaRef } = useSlideshowAdvance({
    active: slideshowActive,
    enabled: canSlideshow,
    isPlayable,
    playbackFailed,
    durationMs: photo?.durationMs,
    slideKey: photoId,
    intervalSeconds: slideshowSeconds,
    onAdvance: advanceSlideshow,
  });

  useEffect(() => {
    if (showInfo && photo) {
      void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
    }
  }, [showInfo, photo?.id]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (shouldIgnoreAppShortcuts(e)) return;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goTo(index - 1, true);
      else if (e.key === 'ArrowRight') goTo(index + 1, true);
      else if (e.key === 'i' || e.key === 'I') setShowInfo((v) => !v);
      else if (e.key === ' ' && canSlideshow) {
        e.preventDefault();
        setSlideshowActive((active) => !active);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [index, goTo, onClose, canSlideshow]);

  if (!photo) return null;

  const zoomPanEnabled = !isPlayable && !slideshowActive;

  return (
    <div className={`lightbox${slideshowActive ? ' lightbox--slideshow' : ''}`}>
      <div className="lightbox-top">
        <span className="lightbox-filename">
          {photo.name}
          {photo.hasEdits && <span className="edited-badge">Edited</span>}
        </span>
        <span className="zoom-hint">
          {index + 1} / {photoIds.length}
          {slideshowActive && <span className="preview-slideshow-badge">Slideshow</span>}
          {zoom > 1 && !slideshowActive ? ` · ${Math.round(zoom * 100)}%` : ''}
        </span>
        <span style={{ flex: 1 }} />
        {canSlideshow && (
          <>
            <button
              className={`icon-button preview-slideshow-toggle${slideshowActive ? ' active' : ''}`}
              title={slideshowActive ? 'Pause slideshow (Space)' : 'Start slideshow (Space)'}
              aria-label={slideshowActive ? 'Pause slideshow' : 'Start slideshow'}
              onClick={() => setSlideshowActive((active) => !active)}
            >
              {slideshowActive ? '⏸' : '▶'}
            </button>
            <label className="preview-slideshow-interval">
              <span>Every</span>
              <select
                value={slideshowSeconds}
                onChange={(e) => setSlideshowSeconds(Number(e.target.value))}
                aria-label="Slideshow interval"
                disabled={slideshowActive}
              >
                {SLIDESHOW_INTERVALS.map((seconds) => (
                  <option key={seconds} value={seconds}>
                    {seconds}s
                  </option>
                ))}
              </select>
            </label>
            <ToolbarSeparator />
          </>
        )}
        <PhotoActionBar
          photo={{ ...photo, hasEdits: hasEdits || photo.hasEdits }}
          isPlayable={isPlayable}
          surface="lightbox"
          similarLoading={similarLoading}
          handlers={{
            onEdit,
            onShowSimilar,
            onDownload: photo.fromBackup && onDownload ? () => onDownload([photo.id]) : undefined,
            onRevert: (photoId) => {
              if (window.confirm('Revert to the original? All edits will be lost.')) {
                void api.revertEdits(photoId).then(() => setHasEdits(false));
              }
            },
          }}
          trailing={
            <>
              <button className="button-secondary" onClick={() => setShowInfo((v) => !v)}>
                Info
              </button>
              <button className="button-secondary" onClick={onClose}>
                Close
              </button>
            </>
          }
        />
      </div>

      <div
        className="lightbox-stage"
        onWheel={zoomPanEnabled ? onWheel : undefined}
        onMouseDown={zoomPanEnabled ? onMouseDown : undefined}
        onMouseMove={zoomPanEnabled ? onMouseMove : undefined}
        onMouseUp={zoomPanEnabled ? onMouseUp : undefined}
        onMouseLeave={zoomPanEnabled ? onMouseLeave : undefined}
        onTouchStart={zoomPanEnabled ? onTouchStart : undefined}
        onTouchMove={zoomPanEnabled ? onTouchMove : undefined}
        onTouchEnd={zoomPanEnabled ? onTouchEnd : undefined}
        onTouchCancel={zoomPanEnabled ? onTouchCancel : undefined}
        onDoubleClick={zoomPanEnabled ? onDoubleClick : undefined}
        style={{ cursor: zoomPanEnabled ? stageCursor : 'default' }}
      >
        {index > 0 && (
          <button
            className="lightbox-nav prev"
            onClick={() => goTo(index - 1, true)}
            aria-label="Previous"
          >
            ‹
          </button>
        )}
        {isVideo ? (
          playbackFailed ? (
            <div className="video-fallback">
              <h3>This video can't be played here</h3>
              <p>The codec isn't supported by the built-in player.</p>
              {supportsOpenExternal() && (
                <button className="button-primary" onClick={() => api.openPhotoExternal(photo.id)}>
                  Open in default player
                </button>
              )}
            </div>
          ) : (
            <video
              ref={mediaRef as React.RefObject<HTMLVideoElement>}
              key={photo.id}
              src={mediaUrl(photo.id)}
              controls={!slideshowActive}
              playsInline
              preload="metadata"
              autoPlay
              onError={() => setPlaybackFailed(true)}
            />
          )
        ) : isAudio ? (
          playbackFailed ? (
            <div className="video-fallback">
              <h3>This track can't be played here</h3>
              <p>The format isn't supported by the built-in player.</p>
              {supportsOpenExternal() && (
                <button className="button-primary" onClick={() => api.openPhotoExternal(photo.id)}>
                  Open in default player
                </button>
              )}
            </div>
          ) : (
            <audio
              ref={mediaRef as React.RefObject<HTMLAudioElement>}
              key={photo.id}
              className="lightbox-audio"
              src={mediaUrl(photo.id)}
              controls={!slideshowActive}
              preload="metadata"
              autoPlay
              onError={() => setPlaybackFailed(true)}
            />
          )
        ) : (
          <div
            className="lightbox-image-wrap"
            style={slideshowActive ? undefined : transformStyle}
          >
            <img src={mediaUrl(photo.id)} alt={photo.name} draggable={false} />
            <FaceOverlay photoId={photo.id} onNamed={onFacesChanged} highlightFaceIds={highlightFaceIds} />
          </div>
        )}
        {index < photoIds.length - 1 && (
          <button
            className="lightbox-nav next"
            onClick={() => goTo(index + 1, true)}
            aria-label="Next"
          >
            ›
          </button>
        )}

        {showInfo && (
          <div className="lightbox-info" onMouseDown={(e) => e.stopPropagation()}>
            <dl>
              <dt>Name</dt>
              <dd>{photo.name}</dd>
              {photoPath && (
                <>
                  <dt>Location</dt>
                  <dd>{photoPath}</dd>
                </>
              )}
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
            </dl>
            <MessageSourceActions
              photo={photo}
              compact
              onViewInMessages={onViewInMessages}
              onRescan={onRescanLocation}
            />
          </div>
        )}
      </div>
    </div>
  );
}
