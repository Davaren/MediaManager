import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { useImageZoomPan } from '../hooks/useImageZoomPan';
import { useOriginalCompare } from '../hooks/useOriginalCompare';
import { usePhotoAnalysisProgress } from '../hooks/usePhotoAnalysisProgress';
import { usePhotoViewerKeyboard } from '../hooks/usePhotoViewerKeyboard';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import { effectiveMediaKind, isPlayableMedia } from '../shared/mediaKind';
import { loadLayoutPrefs, updateLayoutPrefs, type PreviewDetailsTab } from '../shared/layoutPrefs';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import type { PhotoActionHandlers } from '../shared/photoActions';
import FaceOverlay from './FaceOverlay';
import PhotoInfoPanel from './viewer/PhotoInfoPanel';
import PhotoViewerHeader from './viewer/PhotoViewerHeader';
import PhotoActionBar from './PhotoActionBar';
import { useSlideshowAdvance } from '../hooks/useSlideshowAdvance';
import { DEFAULT_SLIDESHOW_SECONDS, SLIDESHOW_INTERVALS } from '../shared/slideshow';

export interface LightboxHandlers {
  onNavigate: (photoId: string) => void;
  onClose: () => void;
  onEdit: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  onFacesChanged?: () => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescanLocation?: (locationId: string) => void;
  onDownload?: (photoIds: string[]) => void;
  onAiAnalyze?: (photoId: string) => void;
  onSendToFolder?: (photoIds: string[]) => void;
  onDelete?: (photoIds: string[]) => void;
  onRepair?: (photoId: string) => void;
  onMetadataSaved?: () => void;
  onFilterPersonByName?: (name: string) => void;
  onFilterSceneTag?: (tag: string) => void;
  onExport?: (photoId: string) => void;
}

interface Props {
  photoIds: string[];
  photoId: string;
  photosById: Map<string, PhotoSummary>;
  similarLoading?: boolean;
  similarDistance?: number;
  highlightFaceIds?: string[];
  autoStartSlideshow?: boolean;
  onSlideshowStarted?: () => void;
  initialSlideshowSeconds?: number;
  handlers: LightboxHandlers;
}

export default function Lightbox({
  photoIds,
  photoId,
  photosById,
  similarLoading,
  similarDistance,
  highlightFaceIds,
  autoStartSlideshow,
  onSlideshowStarted,
  initialSlideshowSeconds = DEFAULT_SLIDESHOW_SECONDS,
  handlers,
}: Props) {
  const {
    onNavigate,
    onClose,
    onEdit,
    onShowSimilar,
    onFacesChanged,
    onViewInMessages,
    onRescanLocation,
    onDownload,
    onAiAnalyze,
    onSendToFolder,
    onDelete,
    onRepair,
    onMetadataSaved,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  } = handlers;

  const photo = photosById.get(photoId);
  const index = photoIds.indexOf(photoId);
  const canSlideshow = photoIds.length > 1;
  const [showInfo, setShowInfo] = useState(false);
  const [infoTab, setInfoTab] = useState<PreviewDetailsTab>(() => loadLayoutPrefs().previewDetailsTab);
  const [showFaceBoxes, setShowFaceBoxes] = useState(() => loadLayoutPrefs().lightboxShowFaceBoxes);
  const [hasEdits, setHasEdits] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [tagMode, setTagMode] = useState(false);
  const {
    zoom,
    resetView,
    zoomIn,
    zoomOut,
    onWheel,
    onMouseDown,
    onMouseMove,
    onMouseUp,
    onMouseLeave,
    onTouchStart,
    onTouchMove,
    onTouchEnd,
    onTouchCancel,
    onDoubleClick,
    transformStyle,
    stageCursor,
  } = useImageZoomPan();
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [slideshowActive, setSlideshowActive] = useState(autoStartSlideshow ?? false);
  const [slideshowSeconds, setSlideshowSeconds] = useState(initialSlideshowSeconds);
  const autoAdvanceRef = useRef(false);
  const prevPhotoIdRef = useRef(photoId);

  const isPlayable = photo ? isPlayableMedia(photo) : false;
  const isPhoto = photo ? effectiveMediaKind(photo) === 'photo' : false;
  const isVideo = photo ? effectiveMediaKind(photo) === 'video' : false;
  const isAudio = photo ? effectiveMediaKind(photo) === 'audio' : false;
  const canAnalyze = isPhoto && !!onAiAnalyze;
  const edited = photo ? hasEdits || photo.hasEdits : false;

  const { isAnalyzing, markAnalyzing } = usePhotoAnalysisProgress(canAnalyze ? photoId : undefined);
  const { showOriginal, originalSrc, loading: originalLoading, toggleOriginal } = useOriginalCompare(
    photoId,
    edited,
  );

  const goTo = useCallback(
    (i: number, manual = false) => {
      if (manual) setSlideshowActive(false);
      if (i >= 0 && i < photoIds.length) {
        resetView();
        setPlaybackFailed(false);
        setTagMode(false);
        onNavigate(photoIds[i]);
      }
    },
    [photoIds, onNavigate, resetView],
  );

  const handleAnalyze = useCallback(() => {
    if (!onAiAnalyze) return;
    markAnalyzing(photoId);
    onAiAnalyze(photoId);
  }, [onAiAnalyze, markAnalyzing, photoId]);

  const toggleFaceBoxes = useCallback(() => {
    setShowFaceBoxes((prev) => {
      const next = !prev;
      updateLayoutPrefs({ lightboxShowFaceBoxes: next });
      return next;
    });
  }, []);

  const faceBoxesVisible = showFaceBoxes || tagMode || (highlightFaceIds?.length ?? 0) > 0;

  useEffect(() => {
    setSlideshowSeconds(initialSlideshowSeconds);
  }, [initialSlideshowSeconds]);

  useEffect(() => {
    if (photo && isPhoto) {
      api.hasEdits(photo.id).then(setHasEdits);
    } else {
      setHasEdits(false);
    }
  }, [photo?.id, photo, isPhoto]);

  useEffect(() => {
    setPlaybackFailed(false);
  }, [photoId]);

  useEffect(() => {
    if (prevPhotoIdRef.current === photoId) return;
    prevPhotoIdRef.current = photoId;
    if (!autoAdvanceRef.current) setSlideshowActive(false);
    autoAdvanceRef.current = false;
    setTagMode(false);
  }, [photoId]);

  useEffect(() => {
    if (!canSlideshow) setSlideshowActive(false);
  }, [canSlideshow]);

  useEffect(() => {
    if (!autoStartSlideshow || !canSlideshow) return;
    setSlideshowActive(true);
    onSlideshowStarted?.();
  }, [autoStartSlideshow, canSlideshow, onSlideshowStarted]);

  useEffect(() => {
    if (photo) {
      void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
    }
  }, [photo?.id, photo]);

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

  usePhotoViewerKeyboard({
    enabled: true,
    canPrev: index > 0,
    canNext: index < photoIds.length - 1,
    canSlideshow,
    onPrev: () => goTo(index - 1, true),
    onNext: () => goTo(index + 1, true),
    onClose,
    onEdit: photo ? () => onEdit(photo) : undefined,
    onToggleTag: isPhoto ? () => setTagMode((v) => !v) : undefined,
    onToggleInfo: () => setShowInfo((v) => !v),
    onToggleFaceBoxes: isPhoto ? toggleFaceBoxes : undefined,
    onToggleSlideshow: () => setSlideshowActive((v) => !v),
    onAnalyze: canAnalyze ? handleAnalyze : undefined,
    onZoomIn: !isPlayable && !tagMode && !slideshowActive ? zoomIn : undefined,
    onZoomOut: !isPlayable && !tagMode && !slideshowActive ? zoomOut : undefined,
    onZoomReset: !isPlayable && !tagMode && !slideshowActive ? resetView : undefined,
  });

  const actionHandlers: PhotoActionHandlers = useMemo(() => {
    if (!photo) return {};
    return {
      onEdit,
      onShowSimilar: onShowSimilar ? () => onShowSimilar(photo, { keepViewer: true }) : undefined,
      onAiAnalyze: canAnalyze ? handleAnalyze : undefined,
      onDownload: photo.fromBackup && onDownload ? () => onDownload([photo.id]) : undefined,
      onSendToFolder: onSendToFolder ? () => onSendToFolder([photo.id]) : undefined,
      onDelete: onDelete ? () => onDelete([photo.id]) : undefined,
      onRepair,
      onRevert: (id) => {
        if (window.confirm('Revert to the original? All edits will be lost.')) {
          void api.revertEdits(id).then(() => {
            setHasEdits(false);
            onMetadataSaved?.();
          });
        }
      },
    };
  }, [
    photo,
    onEdit,
    onShowSimilar,
    canAnalyze,
    handleAnalyze,
    onDownload,
    onSendToFolder,
    onDelete,
    onRepair,
    onMetadataSaved,
  ]);

  if (!photo) return null;

  const zoomPanEnabled = !isPlayable && !slideshowActive && !tagMode;

  return (
    <div className={`lightbox${slideshowActive ? ' lightbox--slideshow' : ''}`}>
      <PhotoViewerHeader
        photo={{ ...photo, hasEdits: edited }}
        similarDistance={similarDistance}
        useCaption
        position={
          <>
            {index + 1} / {photoIds.length}
            {slideshowActive && <span className="preview-slideshow-badge">Slideshow</span>}
            {zoom > 1 && !slideshowActive ? ` · ${Math.round(zoom * 100)}%` : ''}
          </>
        }
        actions={
          <>
            {isPhoto && (
              <button
                className={`icon-button${faceBoxesVisible ? ' active' : ''}`}
                title={faceBoxesVisible ? 'Hide face boxes (B)' : 'Show face boxes (B)'}
                aria-label={faceBoxesVisible ? 'Hide face boxes' : 'Show face boxes'}
                aria-pressed={faceBoxesVisible}
                onClick={toggleFaceBoxes}
              >
                ◎
              </button>
            )}
            <button
              className={`icon-button${showInfo ? ' active' : ''}`}
              title="Info (I)"
              aria-label="Toggle info panel"
              aria-pressed={showInfo}
              onClick={() => setShowInfo((v) => !v)}
            >
              ℹ
            </button>
            <button className="icon-button" title="Close (Esc)" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </>
        }
      />

      <div
        className={`lightbox-stage${isAnalyzing ? ' preview-stage--analyzing' : ''}${tagMode ? ' preview-stage--tagging' : ''}`}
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
        {isAnalyzing && (
          <div className="preview-stage-overlay" aria-live="polite">
            Analyzing…
          </div>
        )}
        {index > 0 && (
          <button className="lightbox-nav prev" onClick={() => goTo(index - 1, true)} aria-label="Previous">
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
          <div className="lightbox-image-wrap" style={slideshowActive ? undefined : transformStyle}>
            <img
              src={showOriginal && originalSrc ? originalSrc : mediaUrl(photo.id)}
              alt={photo.name}
              draggable={false}
            />
            {!showOriginal && !slideshowActive && (
              <FaceOverlay
                photoId={photo.id}
                tagMode={tagMode}
                onTagModeChange={setTagMode}
                onNamed={onFacesChanged}
                highlightFaceIds={highlightFaceIds}
                showBoxes={faceBoxesVisible}
              />
            )}
          </div>
        )}
        {index < photoIds.length - 1 && (
          <button className="lightbox-nav next" onClick={() => goTo(index + 1, true)} aria-label="Next">
            ›
          </button>
        )}

        {showInfo && (
          <div className="lightbox-info lightbox-info--expanded" onMouseDown={(e) => e.stopPropagation()}>
            <PhotoInfoPanel
              photo={photo}
              photoPath={photoPath}
              similarDistance={similarDistance}
              tab={infoTab}
              onTabChange={setInfoTab}
              canAnalyze={canAnalyze}
              isAnalyzing={isAnalyzing}
              onAnalyze={handleAnalyze}
              onPersonClick={onFilterPersonByName}
              onSceneClick={onFilterSceneTag}
              onMetadataSaved={onMetadataSaved}
              onViewInMessages={onViewInMessages}
              onRescan={onRescanLocation}
              compact
            />
          </div>
        )}
      </div>

      {isPhoto && edited && (
        <div className="lightbox-stage-tools">
          <button
            type="button"
            className={`button-secondary${showOriginal ? ' active' : ''}`}
            disabled={originalLoading}
            onClick={() => void toggleOriginal()}
          >
            {originalLoading ? 'Loading…' : showOriginal ? 'Show edited' : 'Show original'}
          </button>
          {onExport && (
            <button type="button" className="button-secondary" onClick={() => onExport(photo.id)}>
              Export
            </button>
          )}
        </div>
      )}

      <footer className="lightbox-bottom">
        {canSlideshow && (
          <div className="lightbox-bottom-slideshow">
            <button
              type="button"
              className={`preview-nav-btn preview-slideshow-toggle${slideshowActive ? ' active' : ''}`}
              title={slideshowActive ? 'Pause slideshow (Space)' : 'Start slideshow (Space)'}
              aria-label={slideshowActive ? 'Pause slideshow' : 'Start slideshow'}
              onClick={() => setSlideshowActive((v) => !v)}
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
          </div>
        )}
        <PhotoActionBar
          photo={{ ...photo, hasEdits: edited }}
          isPlayable={isPlayable}
          surface="lightbox"
          similarLoading={similarLoading}
          tagMode={tagMode}
          onToggleTag={isPhoto ? () => setTagMode((v) => !v) : undefined}
          handlers={actionHandlers}
        />
      </footer>
    </div>
  );
}
