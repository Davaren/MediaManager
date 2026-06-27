import { useCallback, useEffect, useMemo, useState, type MouseEvent } from 'react';
import { api } from '../api';
import { supportsOpenExternal } from '../platform';
import { mediaUrl } from '../mediaUrls';
import {
  loadLayoutPrefs,
  updateLayoutPrefs,
  type PreviewDetailsTab,
} from '../shared/layoutPrefs';
import { viewerOrchestrationRefs } from '../orchestration/viewerOrchestrationRefs';
import {
  filterAnalyzableIds,
  filterBackupIds,
  filterDeletableIds,
  filterStraightenableIds,
  isCopyOnlyScope,
  resolveContextMenuScopedIds,
  type PreviewContextMenuScope,
} from '../shared/contextMenuScope';
import { expandLivePhotoAnalyzeIds, normalizeLivePhotoSelectionIds } from '../shared/livePhotoView';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';
import PhotoContextMenu, { type PhotoContextMenuState } from './PhotoContextMenu';
import PhotoSummaryStrip from './viewer/PhotoSummaryStrip';
import {
  PhotoViewerShellFaceOverlay,
  PhotoViewerShellInfoPanel,
  PhotoViewerShellStageTools,
  usePhotoViewerShell,
  type PhotoViewerShellCallbacks,
} from './viewer/PhotoViewerShell';
import LivePhotoStage from './viewer/LivePhotoStage';
import ViewerNavButton from './viewer/ViewerNavButton';
import ViewerAnalyzeButton from './viewer/ViewerAnalyzeButton';
import ViewerRotateButtons from './viewer/ViewerRotateButtons';
import { IconClose, IconInfo, IconMaximize } from './viewer/ViewerIcons';
import { PhotoViewerRating } from './viewer/PhotoMetaDetails';
import {
  PersonPhotoViewerContextMenu,
  type PersonPhotoViewerContextMenuState,
  type PersonViewerContext,
} from '@modules/people';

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
  onStraighten?: (photoIds: string[]) => void;
  onRestoreStraighten?: (photoId: string) => void;
  onFilterPersonByName?: (name: string) => void;
  onFilterSceneTag?: (tag: string) => void;
  onExport?: (photoId: string) => void;
}

export type { PreviewContextMenuScope };

interface Props {
  photo: PhotoSummary;
  index: number;
  total: number;
  photoIds: string[];
  similarLoading?: boolean;
  similarDistance?: number;
  highlightFaceIds?: string[];
  handlers: PreviewPaneHandlers;
  personViewerContext?: PersonViewerContext;
  contextMenuScope?: PreviewContextMenuScope;
  defaultDetailsExpanded?: boolean;
  embedMetadataOnSave?: boolean;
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
  personViewerContext,
  contextMenuScope,
  defaultDetailsExpanded,
  embedMetadataOnSave,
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
    onStraighten,
    onRestoreStraighten,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  } = handlers;

  const [detailsExpanded, setDetailsExpanded] = useState(
    () => defaultDetailsExpanded ?? loadLayoutPrefs().previewDetailsExpanded,
  );
  const [detailsTab, setDetailsTab] = useState<PreviewDetailsTab>(
    () => loadLayoutPrefs().previewDetailsTab,
  );
  const [contextMenu, setContextMenu] = useState<
    PersonPhotoViewerContextMenuState | PhotoContextMenuState | null
  >(null);
  const [mediaLoadFailed, setMediaLoadFailed] = useState(false);

  const shellCallbacks: PhotoViewerShellCallbacks = {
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
    onStraighten,
    onRestoreStraighten,
    onFilterPersonByName,
    onFilterSceneTag,
    onExport,
  };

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

  const handlePreviewDetailsRequested = useCallback(
    (tab?: string, expanded?: boolean) => {
      const resolvedTab: PreviewDetailsTab =
        tab === 'ai' || tab === 'edit' ? tab : tab === 'summary' ? 'summary' : detailsTab;
      if (tab) setDetailsTab(resolvedTab);
      if (expanded !== false) {
        setDetailsExpanded(true);
        persistDetails(true, resolvedTab);
      }
    },
    [detailsTab, persistDetails],
  );

  useEffect(() => {
    viewerOrchestrationRefs.handlePreviewDetailsRequested.current = handlePreviewDetailsRequested;
    return () => {
      if (viewerOrchestrationRefs.handlePreviewDetailsRequested.current === handlePreviewDetailsRequested) {
        viewerOrchestrationRefs.handlePreviewDetailsRequested.current = null;
      }
    };
  }, [handlePreviewDetailsRequested]);

  const resolvePhotoForShell = useCallback(
    (id: string) => {
      if (id === photo.id) return photo;
      return contextMenuScope?.getPhoto?.(id);
    },
    [photo, contextMenuScope?.getPhoto],
  );

  const shell = usePhotoViewerShell({
    photo,
    callbacks: shellCallbacks,
    resolvePhoto: resolvePhotoForShell,
    highlightFaceIds,
    resetViewOnPhotoChange: true,
    deferSideEffectLoads: false,
    keyboard: {
      enabled: true,
      canPrev: index > 0,
      canNext: index < total - 1,
      onPrev: () => onNavigate(photoIds[index - 1]),
      onNext: () => onNavigate(photoIds[index + 1]),
      onClose,
      onFullscreen: onOpenFullscreen,
      onEdit: () => onEdit(photo),
      onToggleInfo: toggleDetails,
    },
  });

  const title = photo.metadata?.caption ?? photo.name;

  useEffect(() => {
    setContextMenu(null);
    setMediaLoadFailed(false);
  }, [photo.id]);

  const handleStageContextMenu = useCallback(
    (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (personViewerContext) {
        setContextMenu({ x: e.clientX, y: e.clientY });
        return;
      }
      const scopedIds = resolveContextMenuScopedIds(photo.id, contextMenuScope?.selectedIds);
      setContextMenu({
        photo,
        flatIndex: index,
        x: e.clientX,
        y: e.clientY,
        scopedIds,
      });
    },
    [photo, index, personViewerContext, contextMenuScope?.selectedIds],
  );

  const getContextMenuPhoto = useCallback(
    (id: string) => {
      if (id === photo.id) return photo;
      return contextMenuScope?.getPhoto?.(id);
    },
    [photo, contextMenuScope?.getPhoto],
  );

  const photoContextMenuScopedIds = useMemo(() => {
    if (!contextMenu || !('scopedIds' in contextMenu)) return [];
    return contextMenu.scopedIds;
  }, [contextMenu]);

  const effectivePersonContext = useMemo((): PersonViewerContext | undefined => {
    if (!personViewerContext) return undefined;
    let faceIds =
      personViewerContext.personFaceIdsOnPhoto.length > 0
        ? personViewerContext.personFaceIdsOnPhoto
        : (highlightFaceIds ?? []);
    if (highlightFaceIds?.length === 1) {
      faceIds = highlightFaceIds;
    }
    if (faceIds === personViewerContext.personFaceIdsOnPhoto) return personViewerContext;
    return { ...personViewerContext, personFaceIdsOnPhoto: faceIds };
  }, [personViewerContext, highlightFaceIds]);

  return (
    <aside className={`preview-pane${detailsExpanded ? ' preview-pane--details-open' : ''}`}>
      <header className="preview-pane-header">
        <h2 className="preview-pane-title" title={title}>
          {title}
          {photo.hasEdits && <span className="edited-badge">Edited</span>}
          {similarDistance !== undefined && (
            <span className="viewer-similar-badge">~{similarDistance.toFixed(3)}</span>
          )}
        </h2>

        <div className="preview-pane-header-toolbar">
          <PhotoViewerRating rating={photo.metadata?.rating} />

          <div className="preview-pane-header-meta">
            <span className="preview-counter">
              {index + 1}
              <span className="preview-counter-sep">/</span>
              {total}
            </span>
            {!shell.isPlayable && shell.zoom > 1 && (
              <span className="preview-zoom-badge">{Math.round(shell.zoom * 100)}%</span>
            )}
          </div>

          <div className="preview-pane-header-actions">
            {shell.canRotate && !shell.showOriginal && (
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
            <button
              type="button"
              className={`viewer-icon-btn${detailsExpanded ? ' active' : ''}`}
              title="Details (I)"
              aria-label="Toggle details panel"
              aria-pressed={detailsExpanded}
              onClick={toggleDetails}
            >
              <IconInfo size={18} />
            </button>
            <button
              type="button"
              className="viewer-icon-btn"
              title="Full screen (F)"
              aria-label="Full screen"
              onClick={onOpenFullscreen}
            >
              <IconMaximize size={18} />
            </button>
            <button
              type="button"
              className="viewer-icon-btn"
              title="Close preview"
              aria-label="Close preview"
              onClick={onClose}
            >
              <IconClose size={18} />
            </button>
          </div>
        </div>
      </header>

      <div className="preview-body">
        <div className="preview-stage-column">
          <div
            className={`preview-stage${shell.isPlayable ? ' preview-stage--media' : ''}${shell.isAudio ? ' preview-stage--audio' : ''}${shell.tagMode ? ' preview-stage--tagging' : ''}${shell.isAnalyzing ? ' preview-stage--analyzing' : ''}`}
            {...shell.zoomPanHandlers}
            onContextMenu={handleStageContextMenu}
            style={shell.zoomPanEnabled ? { cursor: shell.stageCursor } : undefined}
            title={
              shell.isPlayable
                ? undefined
                : shell.tagMode
                  ? 'Drag a box around a face'
                  : 'Scroll to zoom · drag when zoomed · double-click to zoom'
            }
          >
            {shell.isAnalyzing && (
              <div className="preview-stage-overlay" aria-live="polite">
                Analyzing…
              </div>
            )}
            {index > 0 && (
              <ViewerNavButton
                direction="prev"
                label="Previous photo"
                onClick={() => onNavigate(photoIds[index - 1])}
              />
            )}
            <div className="preview-media">
            {shell.isLivePhoto && !shell.showOriginal ? (
              <LivePhotoStage
                photo={photo}
                stillSrc={shell.resolveMediaUrl(shell.actionPhotoId)}
                motionVideoSrc={shell.motionVideoSrc}
                transformStyle={shell.transformStyle}
                onContextMenu={handleStageContextMenu}
              >
                <PhotoViewerShellFaceOverlay
                  shell={shell}
                  callbacks={shellCallbacks}
                  highlightFaceIds={highlightFaceIds}
                  skipInitialLoad={false}
                />
              </LivePhotoStage>
            ) : shell.isVideo ? (
              shell.playbackFailed ? (
                <div className="preview-video-fallback">
                  <p>Can&apos;t play this video here.</p>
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
                    className="preview-media-element"
                    src={shell.resolveMediaUrl(photo.id)}
                    controls
                    playsInline
                    preload="metadata"
                    onContextMenu={handleStageContextMenu}
                    onError={() => shell.setPlaybackFailed(true)}
                  />
                </div>
              )
            ) : shell.isAudio ? (
              shell.playbackFailed ? (
                <div className="preview-video-fallback">
                  <p>Can&apos;t play this track here.</p>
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
                    onContextMenu={handleStageContextMenu}
                    onError={() => shell.setPlaybackFailed(true)}
                  />
                </div>
              )
            ) : (
              <div className="preview-image-wrap" key={`${photo.id}-${shell.mediaCacheKey}`} style={shell.transformStyle}>
                {mediaLoadFailed ? (
                  <div className="preview-video-fallback">
                    <p>Couldn&apos;t load this image in preview.</p>
                    {supportsOpenExternal() && (
                      <button className="button-secondary" onClick={() => api.openPhotoExternal(photo.id)}>
                        Open in default viewer
                      </button>
                    )}
                  </div>
                ) : (
                  <img
                    key={`${photo.id}-${shell.mediaCacheKey}`}
                    className="preview-media-element"
                    src={shell.showOriginal && shell.originalSrc ? shell.originalSrc : shell.resolveMediaUrl(shell.actionPhotoId)}
                    alt={photo.name}
                    draggable={false}
                    onContextMenu={handleStageContextMenu}
                    onError={() => setMediaLoadFailed(true)}
                  />
                )}
                <PhotoViewerShellFaceOverlay
                  shell={shell}
                  callbacks={shellCallbacks}
                  highlightFaceIds={highlightFaceIds}
                  skipInitialLoad={false}
                />
              </div>
            )}
            </div>
            {index < total - 1 && (
              <ViewerNavButton
                direction="next"
                label="Next photo"
                onClick={() => onNavigate(photoIds[index + 1])}
              />
            )}
          </div>

          {shell.showStageTools && (
            <div className="preview-stage-tools">
              <PhotoViewerShellStageTools shell={shell} onExport={onExport} />
            </div>
          )}
        </div>

        {!detailsExpanded && (
          <PhotoSummaryStrip
            photo={photo}
            canAnalyze={shell.canAnalyze}
            onClick={() => expandDetails('summary')}
          />
        )}

        {detailsExpanded && (
          <div className="preview-details-panel">
            <PhotoViewerShellInfoPanel
              shell={shell}
              callbacks={shellCallbacks}
              similarDistance={similarDistance}
              tab={detailsTab}
              onTabChange={handleTabChange}
              embedMetadataOnSave={embedMetadataOnSave}
            />
          </div>
        )}
      </div>

      {contextMenu && effectivePersonContext && !('scopedIds' in contextMenu) && (
        <PersonPhotoViewerContextMenu
          state={contextMenu}
          photo={photo}
          personContext={effectivePersonContext}
          isPlayable={shell.isPlayable}
          canAnalyze={shell.canAnalyze}
          onClose={() => setContextMenu(null)}
          onOpenFullscreen={onOpenFullscreen}
          onClosePreview={onClose}
          handlers={{
            onEdit,
            onShowSimilar,
            onAiAnalyze: onAiAnalyze ? () => onAiAnalyze(photo.id) : undefined,
            onDownload: onDownload ? () => onDownload([photo.id]) : undefined,
            onDelete: onDelete ? () => onDelete([photo.id]) : undefined,
          }}
        />
      )}

      {contextMenu && 'scopedIds' in contextMenu && !personViewerContext && (
        <PhotoContextMenu
          state={contextMenu}
          selectedCount={photoContextMenuScopedIds.length}
          getPhoto={getContextMenuPhoto}
          tagMode={shell.tagMode}
          onToggleTag={shell.isPhoto ? () => shell.setTagMode((v) => !v) : undefined}
          onClose={() => setContextMenu(null)}
          onOpen={() => onOpenFullscreen()}
          onEditMetadata={() => expandDetails('edit')}
          onEdit={onEdit}
          onShowSimilar={onShowSimilar}
          onViewInMessages={onViewInMessages}
          onDownload={
            onDownload &&
            filterBackupIds(
              photoContextMenuScopedIds,
              getContextMenuPhoto,
              contextMenuScope?.isDownloadablePhoto,
            ).length > 0
              ? () =>
                  onDownload(
                    filterBackupIds(
                      photoContextMenuScopedIds,
                      getContextMenuPhoto,
                      contextMenuScope?.isDownloadablePhoto,
                    ),
                  )
              : undefined
          }
          downloadSelectionCount={(() => {
            const n = filterBackupIds(
              photoContextMenuScopedIds,
              getContextMenuPhoto,
              contextMenuScope?.isDownloadablePhoto,
            ).length;
            return n > 1 ? n : undefined;
          })()}
          onSlideshow={
            contextMenuScope?.onSlideshow
              ? () => {
                  const displayIds = normalizeLivePhotoSelectionIds(
                    photoContextMenuScopedIds,
                    getContextMenuPhoto,
                  );
                  const startId =
                    normalizeLivePhotoSelectionIds([photo.id], getContextMenuPhoto)[0] ?? photo.id;
                  contextMenuScope.onSlideshow!(displayIds, startId);
                }
              : undefined
          }
          slideshowSelectionCount={
            photoContextMenuScopedIds.length > 1 ? photoContextMenuScopedIds.length : undefined
          }
          onAiAnalyze={
            filterAnalyzableIds(photoContextMenuScopedIds, getContextMenuPhoto).length > 0 &&
            (contextMenuScope?.onAiAnalyzeSelection || onAiAnalyze)
              ? () => {
                  const ids = expandLivePhotoAnalyzeIds(
                    photoContextMenuScopedIds,
                    getContextMenuPhoto,
                  );
                  if (contextMenuScope?.onAiAnalyzeSelection) {
                    contextMenuScope.onAiAnalyzeSelection(ids);
                  } else if (onAiAnalyze) {
                    onAiAnalyze(ids[0]!);
                  }
                }
              : undefined
          }
          aiAnalyzeSelectionCount={(() => {
            const n = filterAnalyzableIds(photoContextMenuScopedIds, getContextMenuPhoto).length;
            return n > 1 ? n : undefined;
          })()}
          onRepair={onRepair}
          onStraighten={
            onStraighten &&
            filterStraightenableIds(photoContextMenuScopedIds, getContextMenuPhoto).length > 0
              ? () =>
                  onStraighten(
                    filterStraightenableIds(photoContextMenuScopedIds, getContextMenuPhoto),
                  )
              : undefined
          }
          onRestoreStraighten={
            onRestoreStraighten && photoContextMenuScopedIds.length === 1
              ? () => {
                  const displayId =
                    normalizeLivePhotoSelectionIds(
                      [photoContextMenuScopedIds[0]!],
                      getContextMenuPhoto,
                    )[0] ?? photoContextMenuScopedIds[0]!;
                  onRestoreStraighten(displayId);
                }
              : undefined
          }
          straightenSelectionCount={(() => {
            const n = filterStraightenableIds(photoContextMenuScopedIds, getContextMenuPhoto).length;
            return n > 1 ? n : undefined;
          })()}
          onSendToFolder={
            onSendToFolder
              ? () =>
                  onSendToFolder(
                    normalizeLivePhotoSelectionIds(photoContextMenuScopedIds, getContextMenuPhoto),
                  )
              : undefined
          }
          copyOnly={isCopyOnlyScope(
            photoContextMenuScopedIds,
            getContextMenuPhoto,
            contextMenuScope?.isDeletablePhoto,
          )}
          onDelete={
            onDelete &&
            filterDeletableIds(
              photoContextMenuScopedIds,
              getContextMenuPhoto,
              contextMenuScope?.isDeletablePhoto,
            ).length > 0
              ? () =>
                  onDelete(
                    filterDeletableIds(
                      photoContextMenuScopedIds,
                      getContextMenuPhoto,
                      contextMenuScope?.isDeletablePhoto,
                    ),
                  )
              : undefined
          }
        />
      )}
    </aside>
  );
}
