import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { useImageZoomPan } from '../hooks/useImageZoomPan';
import { useOriginalCompare } from '../hooks/useOriginalCompare';
import { usePhotoAnalysisProgress } from '../hooks/usePhotoAnalysisProgress';
import { usePhotoViewerKeyboard } from '../hooks/usePhotoViewerKeyboard';
import { mediaUrl } from '../mediaUrls';
import { supportsOpenExternal } from '../platform';
import {
  loadLayoutPrefs,
  PREVIEW_DETAILS_EVENT,
  updateLayoutPrefs,
  type PreviewDetailsTab,
} from '../shared/layoutPrefs';
import { effectiveMediaKind, isPlayableMedia } from '../shared/mediaKind';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import type { PhotoActionHandlers } from '../shared/photoActions';
import PhotoInfoPanel from './viewer/PhotoInfoPanel';
import PhotoSummaryStrip from './viewer/PhotoSummaryStrip';
import PhotoViewerHeader from './viewer/PhotoViewerHeader';
import FaceOverlay from './FaceOverlay';
import PhotoActionBar from './PhotoActionBar';

export interface PreviewPaneHandlers {
  onNavigate: (photoId: string) => void;
  onOpenFullscreen: () => void;
  onClose: () => void;
  onEdit: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  onMetadataSaved?: () => void;
  onFacesChanged?: () => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onRescanLocation?: (locationId: string) => void;
  onDownload?: (photoIds: string[]) => void;
  onAiAnalyze?: (photoId: string) => void;
  onSendToFolder?: (photoIds: string[]) => void;
  onDelete?: (photoIds: string[]) => void;
  onRepair?: (photoId: string) => void;
  onFilterPersonByName?: (name: string) => void;
  onFilterSceneTag?: (tag: string) => void;
  onExport?: (photoId: string) => void;
}

interface Props {
  photo: PhotoSummary;
  index: number;
  total: number;
  photoIds: string[];
  similarLoading?: boolean;
  similarDistance?: number;
  highlightFaceIds?: string[];
  handlers: PreviewPaneHandlers;
  defaultDetailsExpanded?: boolean;
}

export default function PreviewPane({
  photo,
  index,
  total,
  photoIds,
  similarLoading,
  similarDistance,
  highlightFaceIds,
  handlers,
  defaultDetailsExpanded,
}: Props) {
  const {
    onNavigate,
    onOpenFullscreen,
    onClose,
    onEdit,
    onShowSimilar,
    onMetadataSaved,
    onFacesChanged,
    onViewInMessages,
    onRescanLocation,
    onDownload,
    onAiAnalyze,
    onSendToFolder,
    onDelete,
    onRepair,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  } = handlers;

  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [tagMode, setTagMode] = useState(false);
  const [detailsExpanded, setDetailsExpanded] = useState(
    () => defaultDetailsExpanded ?? loadLayoutPrefs().previewDetailsExpanded,
  );
  const [detailsTab, setDetailsTab] = useState<PreviewDetailsTab>(
    () => loadLayoutPrefs().previewDetailsTab,
  );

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

  const isPlayable = isPlayableMedia(photo);
  const isPhoto = effectiveMediaKind(photo) === 'photo';
  const isVideo = effectiveMediaKind(photo) === 'video';
  const isAudio = effectiveMediaKind(photo) === 'audio';
  const canAnalyze = isPhoto && !!onAiAnalyze;

  const { isAnalyzing, markAnalyzing } = usePhotoAnalysisProgress(canAnalyze ? photo.id : undefined);
  const { showOriginal, originalSrc, loading: originalLoading, toggleOriginal } = useOriginalCompare(
    photo.id,
    photo.hasEdits,
  );

  const persistDetails = useCallback((expanded: boolean, tab: PreviewDetailsTab) => {
    updateLayoutPrefs({ previewDetailsExpanded: expanded, previewDetailsTab: tab });
  }, []);

  const toggleDetails = useCallback(() => {
    setDetailsExpanded((prev) => {
      const next = !prev;
      persistDetails(next, detailsTab);
      return next;
    });
  }, [detailsTab, persistDetails]);

  const expandDetails = useCallback(
    (tab: PreviewDetailsTab = 'summary') => {
      setDetailsTab(tab);
      setDetailsExpanded(true);
      persistDetails(true, tab);
    },
    [persistDetails],
  );

  const handleTabChange = useCallback(
    (tab: PreviewDetailsTab) => {
      setDetailsTab(tab);
      persistDetails(detailsExpanded, tab);
    },
    [detailsExpanded, persistDetails],
  );

  useEffect(() => {
    const onDetailsRequest = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: PreviewDetailsTab; expanded?: boolean }>).detail;
      if (detail?.tab) setDetailsTab(detail.tab);
      if (detail?.expanded !== false) setDetailsExpanded(true);
    };
    window.addEventListener(PREVIEW_DETAILS_EVENT, onDetailsRequest);
    return () => window.removeEventListener(PREVIEW_DETAILS_EVENT, onDetailsRequest);
  }, []);

  const handleAnalyze = useCallback(() => {
    if (!onAiAnalyze) return;
    markAnalyzing(photo.id);
    onAiAnalyze(photo.id);
  }, [onAiAnalyze, markAnalyzing, photo.id]);

  useEffect(() => {
    void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
  }, [photo.id]);

  useEffect(() => {
    setPlaybackFailed(false);
    resetView();
    setTagMode(false);
  }, [photo.id, resetView]);

  usePhotoViewerKeyboard({
    enabled: true,
    canPrev: index > 0,
    canNext: index < total - 1,
    onPrev: () => onNavigate(photoIds[index - 1]),
    onNext: () => onNavigate(photoIds[index + 1]),
    onClose,
    onFullscreen: onOpenFullscreen,
    onEdit: () => onEdit(photo),
    onToggleTag: isPhoto ? () => setTagMode((v) => !v) : undefined,
    onToggleInfo: toggleDetails,
    onAnalyze: canAnalyze ? handleAnalyze : undefined,
    onZoomIn: !isPlayable && !tagMode ? zoomIn : undefined,
    onZoomOut: !isPlayable && !tagMode ? zoomOut : undefined,
    onZoomReset: !isPlayable && !tagMode ? resetView : undefined,
  });

  const actionHandlers: PhotoActionHandlers = useMemo(
    () => ({
      onEdit,
      onShowSimilar: onShowSimilar ? () => onShowSimilar(photo, { keepViewer: true }) : undefined,
      onAiAnalyze: canAnalyze ? handleAnalyze : undefined,
      onDownload: photo.fromBackup && onDownload ? () => onDownload([photo.id]) : undefined,
      onSendToFolder: onSendToFolder ? () => onSendToFolder([photo.id]) : undefined,
      onDelete: onDelete ? () => onDelete([photo.id]) : undefined,
      onRepair,
      onRevert: (photoId) => {
        if (window.confirm('Revert to the original? All edits will be lost.')) {
          void api.revertEdits(photoId).then(() => onMetadataSaved?.());
        }
      },
    }),
    [
      onEdit,
      onShowSimilar,
      photo,
      canAnalyze,
      handleAnalyze,
      onDownload,
      onSendToFolder,
      onDelete,
      onRepair,
      onMetadataSaved,
    ],
  );

  const zoomPanEnabled = !isPlayable && !tagMode;

  return (
    <aside className={`preview-pane${detailsExpanded ? ' preview-pane--details-open' : ''}`}>
      <PhotoViewerHeader
        photo={photo}
        similarDistance={similarDistance}
        position={
          <>
            {index + 1} / {total}
            {!isPlayable && zoom > 1 && (
              <span className="preview-zoom-hint">{Math.round(zoom * 100)}%</span>
            )}
          </>
        }
        actions={
          <>
            <button
              className={`icon-button${detailsExpanded ? ' active' : ''}`}
              title="Details (I)"
              aria-label="Toggle details panel"
              aria-pressed={detailsExpanded}
              onClick={toggleDetails}
            >
              ℹ
            </button>
            <button
              className="icon-button"
              title="Full screen (F)"
              aria-label="Full screen"
              onClick={onOpenFullscreen}
            >
              ⛶
            </button>
            <button className="icon-button" title="Close preview" aria-label="Close preview" onClick={onClose}>
              ✕
            </button>
          </>
        }
      />

      <div className="preview-toolbar">
        <PhotoActionBar
          photo={photo}
          isPlayable={isPlayable}
          surface="preview-compact"
          similarLoading={similarLoading}
          tagMode={tagMode}
          onToggleTag={() => setTagMode((v) => !v)}
          handlers={actionHandlers}
        />
      </div>

      <div className="preview-body">
        <div className="preview-stage-column">
          <div
            className={`preview-stage${isPlayable ? ' preview-stage--media' : ''}${isAudio ? ' preview-stage--audio' : ''}${tagMode ? ' preview-stage--tagging' : ''}${isAnalyzing ? ' preview-stage--analyzing' : ''}`}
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
            style={zoomPanEnabled ? { cursor: stageCursor } : undefined}
            title={
              isPlayable
                ? undefined
                : tagMode
                  ? 'Drag a box around a face'
                  : 'Scroll to zoom · drag when zoomed · double-click to zoom'
            }
          >
            {isAnalyzing && (
              <div className="preview-stage-overlay" aria-live="polite">
                Analyzing…
              </div>
            )}
            {index > 0 && (
              <button
                type="button"
                className="lightbox-nav prev"
                aria-label="Previous photo"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => onNavigate(photoIds[index - 1])}
              >
                ‹
              </button>
            )}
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
                <img
                  key={showOriginal && originalSrc ? 'original' : photo.id}
                  src={showOriginal && originalSrc ? originalSrc : mediaUrl(photo.id)}
                  alt={photo.name}
                  draggable={false}
                />
                {!showOriginal && (
                  <FaceOverlay
                    photoId={photo.id}
                    tagMode={tagMode}
                    onTagModeChange={setTagMode}
                    onNamed={onFacesChanged}
                    highlightFaceIds={highlightFaceIds}
                  />
                )}
              </div>
            )}
            {index < total - 1 && (
              <button
                type="button"
                className="lightbox-nav next"
                aria-label="Next photo"
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => onNavigate(photoIds[index + 1])}
              >
                ›
              </button>
            )}
          </div>

          {isPhoto && photo.hasEdits && (
            <div className="preview-stage-tools">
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
        </div>

        {!detailsExpanded && (
          <PhotoSummaryStrip
            photo={photo}
            canAnalyze={canAnalyze}
            onClick={() => expandDetails('summary')}
          />
        )}

        {detailsExpanded && (
          <div className="preview-details-panel">
            <PhotoInfoPanel
              photo={photo}
              photoPath={photoPath}
              similarDistance={similarDistance}
              tab={detailsTab}
              onTabChange={handleTabChange}
              canAnalyze={canAnalyze}
              isAnalyzing={isAnalyzing}
              onAnalyze={handleAnalyze}
              onPersonClick={onFilterPersonByName}
              onSceneClick={onFilterSceneTag}
              onMetadataSaved={onMetadataSaved}
              onViewInMessages={onViewInMessages}
              onRescan={onRescanLocation}
            />
          </div>
        )}
      </div>
    </aside>
  );
}
