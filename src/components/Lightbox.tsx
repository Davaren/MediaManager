import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import { loadLayoutPrefs, type PreviewDetailsTab } from '../shared/layoutPrefs';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import {
  PhotoViewerShellActionBar,
  PhotoViewerShellFaceOverlay,
  PhotoViewerShellHeader,
  PhotoViewerShellInfoPanel,
  PhotoViewerShellStageTools,
  usePhotoViewerShell,
  type PhotoViewerShellCallbacks,
} from './viewer/PhotoViewerShell';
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
  /** Called when navigating near the end of the loaded photo list. */
  onRequestPrefetch?: () => void;
}

interface Props {
  photoIds: string[];
  photoId: string;
  photosById: ReadonlyMap<string, PhotoSummary>;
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
    onMetadataSaved,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
    onRequestPrefetch,
  } = handlers;

  const photo = photosById.get(photoId);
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
    onMetadataSaved,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  };

  const shell = usePhotoViewerShell({
    photo,
    callbacks: shellCallbacks,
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
        // Manual prev/next during slideshow should not pause auto-advance.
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

  return (
    <div ref={lightboxRef} className={`lightbox${slideshowActive ? ' lightbox--slideshow' : ''}`}>
      <PhotoViewerShellHeader
        shell={shell}
        similarDistance={similarDistance}
        useCaption
        position={
          <>
            {scopeLabel && <span className="lightbox-scope-label">{scopeLabel}</span>}
            {index + 1} / {photoIds.length}
            {slideshowActive && <span className="preview-slideshow-badge">Slideshow</span>}
            {shell.zoom > 1 && !slideshowActive ? ` · ${Math.round(shell.zoom * 100)}%` : ''}
          </>
        }
        actions={
          <>
            {shell.isPhoto && (
              <button
                className={`icon-button${shell.faceBoxesVisible ? ' active' : ''}`}
                title={shell.faceBoxesVisible ? 'Hide face boxes (B)' : 'Show face boxes (B)'}
                aria-label={shell.faceBoxesVisible ? 'Hide face boxes' : 'Show face boxes'}
                aria-pressed={shell.faceBoxesVisible}
                onClick={shell.toggleFaceBoxes}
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
        className={`lightbox-stage${shell.isAnalyzing ? ' preview-stage--analyzing' : ''}${shell.tagMode ? ' preview-stage--tagging' : ''}`}
        {...shell.zoomPanHandlers}
        style={{ cursor: shell.zoomPanEnabled ? shell.stageCursor : 'default' }}
      >
        {shell.isAnalyzing && (
          <div className="preview-stage-overlay" aria-live="polite">
            Analyzing…
          </div>
        )}
        {index > 0 && (
          <button
            type="button"
            className="lightbox-nav prev"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => goTo(index - 1, true)}
            aria-label="Previous"
          >
            ‹
          </button>
        )}
        {shell.isVideo ? (
          shell.playbackFailed ? (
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
              onError={() => shell.setPlaybackFailed(true)}
            />
          )
        ) : shell.isAudio ? (
          shell.playbackFailed ? (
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
              onError={() => shell.setPlaybackFailed(true)}
            />
          )
        ) : (
          <div className="lightbox-image-wrap" style={slideshowActive ? undefined : shell.transformStyle}>
            <img
              src={shell.showOriginal && shell.originalSrc ? shell.originalSrc : mediaUrl(photo.id)}
              alt={photo.name}
              draggable={false}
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
        {index < photoIds.length - 1 && (
          <button
            type="button"
            className="lightbox-nav next"
            onMouseDown={(e) => e.stopPropagation()}
            onClick={() => goTo(index + 1, true)}
            aria-label="Next"
          >
            ›
          </button>
        )}

        {showInfo && (
          <div className="lightbox-info lightbox-info--expanded" onMouseDown={(e) => e.stopPropagation()}>
            <PhotoViewerShellInfoPanel
              shell={shell}
              callbacks={shellCallbacks}
              similarDistance={similarDistance}
              tab={infoTab}
              onTabChange={setInfoTab}
              compact
            />
          </div>
        )}
      </div>

      {shell.showStageTools && (
        <div className="lightbox-stage-tools">
          <PhotoViewerShellStageTools shell={shell} onExport={onExport} />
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
        <PhotoViewerShellActionBar shell={shell} surface="lightbox" similarLoading={similarLoading} />
      </footer>
    </div>
  );
}
