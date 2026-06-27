import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import { loadLayoutPrefs, type PreviewDetailsTab } from '../shared/layoutPrefs';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import {
  PhotoViewerShellActionBar,
  PhotoViewerShellFaceOverlay,
  PhotoViewerShellInfoPanel,
  PhotoViewerShellStageTools,
  usePhotoViewerShell,
  type PhotoViewerShellCallbacks,
} from './viewer/PhotoViewerShell';
import { useSlideshowAdvance } from '../hooks/useSlideshowAdvance';
import { useChromeAutoHide } from '../hooks/useChromeAutoHide';
import { DEFAULT_SLIDESHOW_SECONDS, SLIDESHOW_INTERVALS } from '../shared/slideshow';
import SlideshowChrome from './lightbox/SlideshowChrome';
import LivePhotoStage from './viewer/LivePhotoStage';
import ViewerNavButton from './viewer/ViewerNavButton';
import ViewerAnalyzeButton from './viewer/ViewerAnalyzeButton';
import ViewerRotateButtons from './viewer/ViewerRotateButtons';
import { IconClose, IconFaces, IconInfo, IconPause, IconPlay } from './viewer/ViewerIcons';
import { PhotoViewerRating } from './viewer/PhotoMetaDetails';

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
  onStraighten?: (photoIds: string[]) => void;
  onMetadataSaved?: () => void;
  onFilterPersonByName?: (name: string) => void;
  onFilterSceneTag?: (tag: string) => void;
  onExport?: (photoId: string) => void;
  onRequestPrefetch?: () => void;
}

interface Props {
  photoIds: string[];
  photoId: string;
  photosById: ReadonlyMap<string, PhotoSummary>;
  getPhoto?: (id: string) => PhotoSummary | undefined;
  scopeLabel?: string;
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
  getPhoto,
  scopeLabel,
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
    onStraighten,
    onMetadataSaved,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
    onRequestPrefetch,
  } = handlers;

  const resolvePhoto = getPhoto ?? ((id: string) => photosById.get(id));
  const photo = resolvePhoto(photoId);
  const index = photoIds.indexOf(photoId);
  const canSlideshow = photoIds.length > 1;
  const [showInfo, setShowInfo] = useState(false);
  const [infoTab, setInfoTab] = useState<PreviewDetailsTab>(() => loadLayoutPrefs().previewDetailsTab);
  const [slideshowActive, setSlideshowActive] = useState(autoStartSlideshow ?? false);
  const [slideshowSeconds, setSlideshowSeconds] = useState(initialSlideshowSeconds);
  const autoAdvanceRef = useRef(false);
  const prevPhotoIdRef = useRef(photoId);
  const goToRef = useRef<(i: number, manual?: boolean) => void>(() => {});
  const lightboxRef = useRef<HTMLDivElement>(null);

  const { chromeVisible, revealChrome } = useChromeAutoHide(slideshowActive);

  const shellCallbacks: PhotoViewerShellCallbacks = {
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
    onStraighten,
    onMetadataSaved,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  };

  const shell = usePhotoViewerShell({
    photo,
    callbacks: shellCallbacks,
    resolvePhoto,
    highlightFaceIds,
    trackEdits: true,
    faceBoxPreference: 'lightbox',
    zoomPanBlocked: slideshowActive,
    keyboard: {
      enabled: true,
      canPrev: index > 0,
      canNext: index < photoIds.length - 1,
      canSlideshow,
      onPrev: () => goToRef.current(index - 1, true),
      onNext: () => goToRef.current(index + 1, true),
      onClose: () => {
        if (slideshowActive) {
          setSlideshowActive(false);
        } else {
          onClose();
        }
      },
      onEdit: photo ? () => onEdit(photo) : undefined,
      onToggleInfo: () => setShowInfo((v) => !v),
      onToggleSlideshow: () => setSlideshowActive((v) => !v),
    },
  });

  const goTo = useCallback(
    (i: number, manual = false) => {
      if (manual) {
        autoAdvanceRef.current = true;
        if (i > index && i >= photoIds.length - 3) {
          onRequestPrefetch?.();
        }
      }
      if (i >= 0 && i < photoIds.length) {
        shell.resetView();
        shell.setPlaybackFailed(false);
        shell.setTagMode(false);
        onNavigate(photoIds[i]);
      }
    },
    [photoIds, onNavigate, shell, index, onRequestPrefetch],
  );

  goToRef.current = goTo;

  useEffect(() => {
    setSlideshowSeconds(initialSlideshowSeconds);
  }, [initialSlideshowSeconds]);

  useEffect(() => {
    if (prevPhotoIdRef.current === photoId) return;
    prevPhotoIdRef.current = photoId;
    if (!autoAdvanceRef.current) setSlideshowActive(false);
    autoAdvanceRef.current = false;
    shell.setTagMode(false);
  }, [photoId, shell.setTagMode]);

  useEffect(() => {
    if (!canSlideshow) setSlideshowActive(false);
  }, [canSlideshow]);

  useEffect(() => {
    if (slideshowActive) setShowInfo(false);
  }, [slideshowActive]);

  useEffect(() => {
    const el = lightboxRef.current;
    if (!el) return;

    if (slideshowActive) {
      void el.requestFullscreen?.().catch(() => {});
    } else if (document.fullscreenElement === el) {
      void document.exitFullscreen?.().catch(() => {});
    }
  }, [slideshowActive]);

  useEffect(() => {
    const el = lightboxRef.current;
    if (!el) return;

    const onFullscreenChange = () => {
      if (slideshowActive && document.fullscreenElement !== el) {
        setSlideshowActive(false);
      }
    };

    document.addEventListener('fullscreenchange', onFullscreenChange);
    return () => document.removeEventListener('fullscreenchange', onFullscreenChange);
  }, [slideshowActive]);

  useEffect(() => {
    const el = lightboxRef.current;
    return () => {
      if (el && document.fullscreenElement === el) {
        void document.exitFullscreen?.().catch(() => {});
      }
    };
  }, []);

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
    isPlayable: shell.isPlayable,
    playbackFailed: shell.playbackFailed,
    durationMs: photo?.durationMs,
    slideKey: photoId,
    intervalSeconds: slideshowSeconds,
    onAdvance: advanceSlideshow,
  });

  if (!photo) return null;

  const title = photo.metadata?.caption ?? photo.name;
  const navVariant = slideshowActive ? 'slideshow' : 'default';

  return (
    <div
      ref={lightboxRef}
      className={`lightbox${slideshowActive ? ' lightbox--slideshow' : ''}${showInfo ? ' lightbox--info-open' : ''}`}
      role="dialog"
      aria-modal="true"
      aria-label={slideshowActive ? 'Slideshow' : 'Photo viewer'}
    >
      {!slideshowActive && (
        <header className="lightbox-header">
          <div className="lightbox-header-main">
            <h2 className="lightbox-title" title={title}>
              {title}
              {photo.hasEdits && <span className="edited-badge">Edited</span>}
              {photo.isLivePhoto && <span className="live-photo-badge live-photo-badge--viewer">LIVE</span>}
              {similarDistance !== undefined && (
                <span className="viewer-similar-badge">~{similarDistance.toFixed(3)}</span>
              )}
            </h2>
            <PhotoViewerRating rating={photo.metadata?.rating} />
          </div>

          <div className="lightbox-header-center">
            {scopeLabel && <span className="lightbox-scope-label">{scopeLabel}</span>}
            <span className="lightbox-counter">
              {index + 1}
              <span className="lightbox-counter-sep">/</span>
              {photoIds.length}
            </span>
            {shell.zoom > 1 && (
              <span className="lightbox-zoom-badge">{Math.round(shell.zoom * 100)}%</span>
            )}
          </div>

          <div className="lightbox-header-actions">
            {shell.canRotate && !slideshowActive && !shell.showOriginal && (
              <ViewerRotateButtons
                disabled={shell.rotating || shell.tagMode}
                onRotate={(direction) => void shell.handleRotate(direction)}
                onStraighten={
                  shell.canStraighten ? () => void shell.handleStraighten() : undefined
                }
              />
            )}
            {shell.canAnalyze && (
              <ViewerAnalyzeButton
                analyzing={shell.isAnalyzing}
                onClick={shell.handleAnalyze}
              />
            )}
            {shell.isPhoto && (
              <button
                type="button"
                className={`viewer-icon-btn${shell.faceBoxesVisible ? ' active' : ''}`}
                title={shell.faceBoxesVisible ? 'Hide face boxes (B)' : 'Show face boxes (B)'}
                aria-label={shell.faceBoxesVisible ? 'Hide face boxes' : 'Show face boxes'}
                aria-pressed={shell.faceBoxesVisible}
                onClick={shell.toggleFaceBoxes}
              >
                <IconFaces size={18} />
              </button>
            )}
            <button
              type="button"
              className={`viewer-icon-btn${showInfo ? ' active' : ''}`}
              title="Info (I)"
              aria-label="Toggle info panel"
              aria-pressed={showInfo}
              onClick={() => setShowInfo((v) => !v)}
            >
              <IconInfo size={18} />
            </button>
            <button
              type="button"
              className="viewer-icon-btn"
              title="Close (Esc)"
              aria-label="Close"
              onClick={onClose}
            >
              <IconClose size={18} />
            </button>
          </div>
        </header>
      )}

      <div
        className={`lightbox-stage${shell.isAnalyzing ? ' preview-stage--analyzing' : ''}${shell.tagMode ? ' preview-stage--tagging' : ''}`}
        {...shell.zoomPanHandlers}
        style={{ cursor: shell.zoomPanEnabled ? shell.stageCursor : 'default' }}
        onClick={slideshowActive ? revealChrome : undefined}
      >
        {shell.isAnalyzing && (
          <div className="preview-stage-overlay" aria-live="polite">
            Analyzing…
          </div>
        )}

        {index > 0 && (
          <ViewerNavButton
            direction="prev"
            variant={navVariant}
            label="Previous"
            onClick={() => goTo(index - 1, true)}
          />
        )}

        <div className={`lightbox-media${slideshowActive ? ' lightbox-media--slideshow' : ''}`}>
          {shell.isLivePhoto && !shell.showOriginal ? (
            <LivePhotoStage
              photo={photo}
              stillSrc={shell.resolveMediaUrl(shell.actionPhotoId)}
              motionVideoSrc={shell.motionVideoSrc}
              transformStyle={slideshowActive ? undefined : shell.transformStyle}
              slideshowActive={slideshowActive}
              zoomPanBlocked={slideshowActive}
            >
              <PhotoViewerShellFaceOverlay
                shell={shell}
                callbacks={shellCallbacks}
                highlightFaceIds={highlightFaceIds}
                hidden={slideshowActive}
                showBoxes={shell.faceBoxesVisible}
              />
            </LivePhotoStage>
          ) : shell.isVideo ? (
            shell.playbackFailed ? (
              <div className="lightbox-fallback">
                <h3>This video can&apos;t be played here</h3>
                <p>The codec isn&apos;t supported by the built-in player.</p>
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
                className="lightbox-media-element"
                src={shell.resolveMediaUrl(photo.id)}
                controls={!slideshowActive}
                playsInline
                preload="metadata"
                autoPlay
                onError={() => shell.setPlaybackFailed(true)}
              />
            )
          ) : shell.isAudio ? (
            shell.playbackFailed ? (
              <div className="lightbox-fallback">
                <h3>This track can&apos;t be played here</h3>
                <p>The format isn&apos;t supported by the built-in player.</p>
                {supportsOpenExternal() && (
                  <button className="button-primary" onClick={() => api.openPhotoExternal(photo.id)}>
                    Open in default player
                  </button>
                )}
              </div>
            ) : (
              <div className="lightbox-audio-wrap">
                <audio
                  ref={mediaRef as React.RefObject<HTMLAudioElement>}
                  key={photo.id}
                  className="lightbox-media-element lightbox-audio"
                  src={shell.resolveMediaUrl(photo.id)}
                  controls={!slideshowActive}
                  preload="metadata"
                  autoPlay
                  onError={() => shell.setPlaybackFailed(true)}
                />
              </div>
            )
          ) : (
            <div
              className="lightbox-image-wrap"
              key={`${photo.id}-${shell.mediaCacheKey}`}
              style={slideshowActive ? undefined : shell.transformStyle}
            >
              <img
                key={`${photo.id}-${shell.mediaCacheKey}`}
                src={shell.showOriginal && shell.originalSrc ? shell.originalSrc : shell.resolveMediaUrl(shell.actionPhotoId)}
                alt={photo.name}
                draggable={false}
                className="lightbox-media-element"
              />
              <PhotoViewerShellFaceOverlay
                shell={shell}
                callbacks={shellCallbacks}
                highlightFaceIds={highlightFaceIds}
                hidden={slideshowActive}
                showBoxes={shell.faceBoxesVisible}
              />
            </div>
          )}
        </div>

        {index < photoIds.length - 1 && (
          <ViewerNavButton
            direction="next"
            variant={navVariant}
            label="Next"
            onClick={() => goTo(index + 1, true)}
          />
        )}

        {showInfo && !slideshowActive && (
          <>
            <button
              type="button"
              className="lightbox-info-backdrop"
              aria-label="Close info panel"
              onClick={() => setShowInfo(false)}
            />
            <aside className="lightbox-info-panel" onMouseDown={(e) => e.stopPropagation()}>
              <div className="lightbox-info-panel-header">
                <span>Details</span>
                <button
                  type="button"
                  className="viewer-icon-btn"
                  aria-label="Close info panel"
                  onClick={() => setShowInfo(false)}
                >
                  <IconClose size={16} />
                </button>
              </div>
              <PhotoViewerShellInfoPanel
                shell={shell}
                callbacks={shellCallbacks}
                similarDistance={similarDistance}
                tab={infoTab}
                onTabChange={setInfoTab}
                compact
              />
            </aside>
          </>
        )}
      </div>

      {slideshowActive && (
        <SlideshowChrome
          index={index}
          total={photoIds.length}
          title={title}
          scopeLabel={scopeLabel}
          intervalSeconds={slideshowSeconds}
          slideKey={photoId}
          chromeVisible={chromeVisible}
          onReveal={revealChrome}
          onPause={() => setSlideshowActive(false)}
          onExit={() => {
            setSlideshowActive(false);
            onClose();
          }}
        />
      )}

      {!slideshowActive && shell.showStageTools && (
        <div className="lightbox-stage-tools">
          <PhotoViewerShellStageTools shell={shell} onExport={onExport} />
        </div>
      )}

      {!slideshowActive && (
        <footer className="lightbox-footer">
          {canSlideshow && (
            <div className="lightbox-slideshow-controls">
              <button
                type="button"
                className={`lightbox-slideshow-btn${slideshowActive ? ' active' : ''}`}
                title={slideshowActive ? 'Pause slideshow (Space)' : 'Start slideshow (Space)'}
                aria-label={slideshowActive ? 'Pause slideshow' : 'Start slideshow'}
                onClick={() => setSlideshowActive((v) => !v)}
              >
                {slideshowActive ? <IconPause size={16} /> : <IconPlay size={16} />}
                <span>{slideshowActive ? 'Pause' : 'Slideshow'}</span>
              </button>
              <div className="lightbox-interval-picker" role="group" aria-label="Slideshow interval">
                {SLIDESHOW_INTERVALS.map((seconds) => (
                  <button
                    key={seconds}
                    type="button"
                    className={`lightbox-interval-btn${slideshowSeconds === seconds ? ' active' : ''}`}
                    disabled={slideshowActive}
                    aria-pressed={slideshowSeconds === seconds}
                    onClick={() => setSlideshowSeconds(seconds)}
                  >
                    {seconds}s
                  </button>
                ))}
              </div>
            </div>
          )}
          <PhotoViewerShellActionBar shell={shell} surface="lightbox" similarLoading={similarLoading} />
        </footer>
      )}
    </div>
  );
}
