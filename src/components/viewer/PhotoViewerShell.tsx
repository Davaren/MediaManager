import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '../../api';
import { bumpPhotoMediaCacheVersion, mediaDisplayUrl, mediaMotionUrl, mediaUrl, photoMediaCacheVersion } from '../../mediaUrls';
import { evictPhotoMediaCaches } from '../../media/evictPhotoMedia';
import { confirmAsync, toastError, toastSuccess, toastInfo } from '../../lib/globalFeedback';
import { useImageZoomPan } from '../../hooks/useImageZoomPan';
import { useSwipeNavigation } from '../../hooks/useSwipeNavigation';
import { useOriginalCompare } from '../../hooks/useOriginalCompare';
import { usePhotoAnalysisProgress } from '../../hooks/usePhotoAnalysisProgress';
import {
  usePhotoViewerKeyboard,
  type PhotoViewerKeyboardHandlers,
} from '../../hooks/usePhotoViewerKeyboard';
import { loadLayoutPrefs, updateLayoutPrefs, type PreviewDetailsTab } from '../../shared/layoutPrefs';
import { photoDisplayRevision } from '../../shared/photoDisplayRevision';
import { isRepairablePhoto } from '../../shared/imageRepair';
import {
  normalizeLivePhotoSelectionId,
  primaryLivePhotoForDisplay,
  type LivePhotoViewResolve,
} from '../../shared/livePhotoView';
import { effectiveMediaKind, isFaceAnalyzableMedia, isPlayableMedia } from '../../shared/mediaKind';
import { supportsImageStraighten } from '../../platform';
import type { PhoneMessageLink, PhotoSummary, RotateDirection } from '../../shared/types';
import type { PhotoActionHandlers } from '../../shared/photoActions';
import type { PhotoActionBarSurface } from '../PhotoActionBar';
import { FaceOverlay } from '@modules/people';
import PhotoActionBar from '../PhotoActionBar';
import PhotoInfoPanel from './PhotoInfoPanel';
import PhotoViewerHeader from './PhotoViewerHeader';

export { photoDisplayRevision } from '../../shared/photoDisplayRevision';

export interface PhotoViewerShellCallbacks {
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
  onRestoreStraighten?: (photoId: string) => void | Promise<boolean>;
  onExport?: (photoId: string) => void;
  onFilterPersonByName?: (name: string) => void;
  onFilterSceneTag?: (tag: string) => void;
}

export interface UsePhotoViewerShellOptions {
  photo: PhotoSummary | undefined;
  callbacks: PhotoViewerShellCallbacks;
  highlightFaceIds?: string[];
  /** Fetch api.hasEdits and merge with photo.hasEdits (lightbox). */
  trackEdits?: boolean;
  /** When true, reset zoom/pan on photo change (preview pane). */
  resetViewOnPhotoChange?: boolean;
  /** Skip preview-only API loads (path, edits, straighten backup). */
  deferSideEffectLoads?: boolean;
  /** Extra condition that disables zoom/pan (e.g. slideshow). */
  zoomPanBlocked?: boolean;
  /** Persist and toggle face-box visibility (lightbox). */
  faceBoxPreference?: 'lightbox';
  /** Resolve live photo bundle members for display-oriented actions. */
  resolvePhoto?: LivePhotoViewResolve;
  keyboard: Omit<
    PhotoViewerKeyboardHandlers,
    'onZoomIn' | 'onZoomOut' | 'onZoomReset' | 'onToggleTag' | 'onAnalyze'
  >;
}

export interface PhotoViewerShellState {
  photo: PhotoSummary | undefined;
  /** Primary still id used for edit, straighten, restore, and other display actions. */
  actionPhotoId: string;
  displayPhoto: PhotoSummary;
  photoPath: string | null;
  tagMode: boolean;
  setTagMode: React.Dispatch<React.SetStateAction<boolean>>;
  playbackFailed: boolean;
  setPlaybackFailed: React.Dispatch<React.SetStateAction<boolean>>;
  isPlayable: boolean;
  isPhoto: boolean;
  isVideo: boolean;
  isAudio: boolean;
  canAnalyze: boolean;
  isAnalyzing: boolean;
  handleAnalyze: () => void;
  showOriginal: boolean;
  originalSrc: string | null;
  originalLoading: boolean;
  toggleOriginal: () => Promise<void>;
  edited: boolean;
  zoom: number;
  resetView: () => void;
  zoomPanEnabled: boolean;
  zoomPanHandlers: {
    onWheel?: (e: React.WheelEvent) => void;
    onMouseDown?: (e: React.MouseEvent) => void;
    onMouseMove?: (e: React.MouseEvent) => void;
    onMouseUp?: (e: React.MouseEvent) => void;
    onMouseLeave?: (e: React.MouseEvent) => void;
    onTouchStart?: (e: React.TouchEvent) => void;
    onTouchMove?: (e: React.TouchEvent) => void;
    onTouchEnd?: (e: React.TouchEvent) => void;
    onTouchCancel?: (e: React.TouchEvent) => void;
    onDoubleClick?: (e: React.MouseEvent) => void;
  };
  stageCursor: string;
  transformStyle: CSSProperties | undefined;
  actionHandlers: PhotoActionHandlers;
  faceBoxesVisible: boolean;
  toggleFaceBoxes: (() => void) | undefined;
  showStageTools: boolean;
  canRotate: boolean;
  canStraighten: boolean;
  rotating: boolean;
  handleRotate: (direction: RotateDirection) => Promise<void>;
  handleStraighten: () => Promise<void>;
  resolveMediaUrl: (photoId: string, overrideSrc?: string | null) => string;
  mediaVersion: number;
  mediaCacheKey: number;
  isLivePhoto: boolean;
  motionVideoSrc: string | null;
}

export function usePhotoViewerShell({
  photo,
  callbacks,
  highlightFaceIds,
  trackEdits = false,
  resetViewOnPhotoChange = false,
  deferSideEffectLoads = false,
  zoomPanBlocked = false,
  faceBoxPreference,
  resolvePhoto,
  keyboard,
}: UsePhotoViewerShellOptions): PhotoViewerShellState {
  const {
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
    onExport,
    onFilterPersonByName,
    onFilterSceneTag,
  } = callbacks;

  const [hasEdits, setHasEdits] = useState(false);
  const [straightenBackupAvailable, setStraightenBackupAvailable] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [tagMode, setTagMode] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [showFaceBoxes, setShowFaceBoxes] = useState(
    () => faceBoxPreference === 'lightbox' && loadLayoutPrefs().lightboxShowFaceBoxes,
  );
  const [rotating, setRotating] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);
  const photoRevisionRef = useRef<string | null>(null);

  const stillPhoto = useMemo(
    () => (photo ? primaryLivePhotoForDisplay(photo, resolvePhoto) ?? photo : undefined),
    [photo, resolvePhoto],
  );

  const actionPhotoId = useMemo(() => {
    if (!stillPhoto) return '';
    return resolvePhoto
      ? normalizeLivePhotoSelectionId(stillPhoto, stillPhoto.id, resolvePhoto)
      : stillPhoto.id;
  }, [stillPhoto, resolvePhoto]);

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

  const bustDisplayedMediaCache = useCallback(() => {
    if (!actionPhotoId) return;
    evictPhotoMediaCaches(actionPhotoId);
    setMediaVersion(bumpPhotoMediaCacheVersion());
  }, [actionPhotoId]);

  const refreshDisplayedMedia = useCallback(
    (opts?: { resetView?: boolean; hasEdits?: boolean; straightenBackupAvailable?: boolean }) => {
      if (!stillPhoto) return;
      if (opts?.resetView !== false) resetView();
      bustDisplayedMediaCache();
      if (opts?.hasEdits !== undefined && trackEdits) setHasEdits(opts.hasEdits);
      if (opts?.straightenBackupAvailable !== undefined) {
        setStraightenBackupAvailable(opts.straightenBackupAvailable);
      }
      onFacesChanged?.();
      onMetadataSaved?.();
    },
    [stillPhoto, resetView, bustDisplayedMediaCache, trackEdits, onFacesChanged, onMetadataSaved],
  );

  const isPlayable = stillPhoto ? isPlayableMedia(stillPhoto) : false;
  const isPhoto = stillPhoto ? effectiveMediaKind(stillPhoto) === 'photo' : false;
  const isVideo = stillPhoto ? effectiveMediaKind(stillPhoto) === 'video' : false;
  const isAudio = stillPhoto ? effectiveMediaKind(stillPhoto) === 'audio' : false;
  const canAnalyze = isFaceAnalyzableMedia(stillPhoto) && !!onAiAnalyze && !!stillPhoto;
  const canRotate = isPhoto && !isPlayable && !!stillPhoto;
  const canStraighten =
    !!stillPhoto && canRotate && supportsImageStraighten() && isRepairablePhoto(stillPhoto);
  const edited = !!(stillPhoto && (trackEdits ? hasEdits || stillPhoto.hasEdits : stillPhoto.hasEdits));
  const displayPhoto = stillPhoto
    ? trackEdits
      ? { ...stillPhoto, hasEdits: edited }
      : stillPhoto
    : ({} as PhotoSummary);
  const isLivePhoto = !!(stillPhoto?.isLivePhoto);
  const motionVideoSrc = useMemo(() => {
    if (!stillPhoto?.isLivePhoto || zoomPanBlocked) return null;
    if (stillPhoto.livePhotoCompanionId) return mediaUrl(stillPhoto.livePhotoCompanionId);
    return mediaMotionUrl(stillPhoto.id);
  }, [stillPhoto, zoomPanBlocked]);

  const { isAnalyzing, markAnalyzing } = usePhotoAnalysisProgress(
    canAnalyze && actionPhotoId ? actionPhotoId : undefined,
  );
  const { showOriginal, originalSrc, loading: originalLoading, toggleOriginal } = useOriginalCompare(
    actionPhotoId,
    edited,
  );

  const toggleFaceBoxes = useCallback(() => {
    if (faceBoxPreference !== 'lightbox') return;
    setShowFaceBoxes((prev) => {
      const next = !prev;
      updateLayoutPrefs({ lightboxShowFaceBoxes: next });
      return next;
    });
  }, [faceBoxPreference]);

  const faceBoxesVisible =
    faceBoxPreference === 'lightbox'
      ? showFaceBoxes || tagMode || (highlightFaceIds?.length ?? 0) > 0
      : tagMode || (highlightFaceIds?.length ?? 0) > 0;

  const handleAnalyze = useCallback(() => {
    if (!onAiAnalyze || !actionPhotoId) return;
    markAnalyzing(actionPhotoId);
    onAiAnalyze(actionPhotoId);
  }, [onAiAnalyze, markAnalyzing, actionPhotoId]);

  const handleRotate = useCallback(
    async (direction: RotateDirection) => {
      if (!actionPhotoId || !canRotate || rotating) return;
      setRotating(true);
      try {
        const ok = await api.rotatePhoto(actionPhotoId, direction);
        if (!ok) return;
        refreshDisplayedMedia({ hasEdits: true });
      } catch (err) {
        toastError(String(err instanceof Error ? err.message : err));
      } finally {
        setRotating(false);
      }
    },
    [actionPhotoId, canRotate, rotating, refreshDisplayedMedia],
  );

  const handleStraighten = useCallback(async () => {
    if (!actionPhotoId || !canRotate || rotating) return;
    setRotating(true);
    try {
      const result = await api.straightenPhoto(actionPhotoId);
      if (result.ok) {
        toastSuccess('Photo straightened');
        refreshDisplayedMedia({ hasEdits: true, straightenBackupAvailable: true });
      } else if (result.reason === 'already_upright') {
        toastInfo('Already upright');
      } else if (result.reason === 'ambiguous') {
        toastInfo('Could not determine orientation');
      } else if (result.reason) {
        toastInfo(`Skipped: ${result.reason.replaceAll('_', ' ')}`);
      }
    } catch (err) {
      toastError(String(err instanceof Error ? err.message : err));
    } finally {
      setRotating(false);
    }
  }, [actionPhotoId, canRotate, rotating, refreshDisplayedMedia]);

  const resolveMediaUrl = useCallback(
    (photoId: string, overrideSrc?: string | null) => {
      if (overrideSrc) return overrideSrc;
      if (!stillPhoto) return mediaDisplayUrl(photoId);
      const version = photoMediaCacheVersion(stillPhoto, mediaVersion);
      return mediaDisplayUrl(photoId, version);
    },
    [mediaVersion, stillPhoto],
  );

  useEffect(() => {
    if (deferSideEffectLoads || !actionPhotoId || !canStraighten) {
      setStraightenBackupAvailable(false);
      return;
    }
    void api.hasStraightenBackup(actionPhotoId).then(setStraightenBackupAvailable);
  }, [actionPhotoId, stillPhoto?.mtimeMs, canStraighten, deferSideEffectLoads]);

  useEffect(() => {
    if (deferSideEffectLoads || !actionPhotoId) {
      setHasEdits(false);
      return;
    }
    if (trackEdits && isPhoto) {
      void api.hasEdits(actionPhotoId).then(setHasEdits);
    } else {
      setHasEdits(false);
    }
  }, [actionPhotoId, isPhoto, trackEdits, deferSideEffectLoads]);

  useEffect(() => {
    if (deferSideEffectLoads || !actionPhotoId) {
      setPhotoPath(null);
      return;
    }
    void api.getPhoto(actionPhotoId).then((full) => setPhotoPath(full?.path ?? null));
  }, [actionPhotoId, deferSideEffectLoads]);

  useEffect(() => {
    if (!photo) return;
    setPlaybackFailed(false);
    setTagMode(false);
    setMediaVersion(0);
    photoRevisionRef.current = null;
    if (resetViewOnPhotoChange) resetView();
  }, [photo?.id, resetView, resetViewOnPhotoChange]);

  useEffect(() => {
    if (!stillPhoto) return;
    const revision = photoDisplayRevision(stillPhoto);
    const prev = photoRevisionRef.current;
    photoRevisionRef.current = revision;
    if (prev !== null && prev !== revision) {
      bustDisplayedMediaCache();
    }
  }, [
    stillPhoto,
    stillPhoto?.mtimeMs,
    stillPhoto?.editUpdatedAt,
    stillPhoto?.hasEdits,
    stillPhoto?.width,
    stillPhoto?.height,
    bustDisplayedMediaCache,
  ]);

  const zoomPanEnabled = !isPlayable && !zoomPanBlocked && !tagMode;

  const swipeNavigation = useSwipeNavigation({
    enabled: zoomPanEnabled && zoom === 1,
    onSwipeLeft: keyboard.canNext ? keyboard.onNext : undefined,
    onSwipeRight: keyboard.canPrev ? keyboard.onPrev : undefined,
  });

  usePhotoViewerKeyboard({
    ...keyboard,
    onToggleTag: isPhoto ? () => setTagMode((v) => !v) : undefined,
    onToggleFaceBoxes:
      faceBoxPreference === 'lightbox' && isPhoto ? toggleFaceBoxes : keyboard.onToggleFaceBoxes,
    onAnalyze: canAnalyze ? handleAnalyze : undefined,
    onZoomIn: zoomPanEnabled ? zoomIn : undefined,
    onZoomOut: zoomPanEnabled ? zoomOut : undefined,
    onZoomReset: zoomPanEnabled ? resetView : undefined,
  });

  const actionHandlers: PhotoActionHandlers = useMemo(() => {
    if (!stillPhoto || !actionPhotoId) return {};
    return {
      onEdit: onEdit ? () => onEdit(stillPhoto) : undefined,
      onShowSimilar: onShowSimilar
        ? () => onShowSimilar(stillPhoto, { keepViewer: true })
        : undefined,
      onAiAnalyze: onAiAnalyze
        ? () => {
            markAnalyzing(actionPhotoId);
            onAiAnalyze(actionPhotoId);
          }
        : undefined,
      onDownload:
        stillPhoto.fromBackup && onDownload ? () => onDownload([actionPhotoId]) : undefined,
      onSendToFolder: onSendToFolder ? () => onSendToFolder([actionPhotoId]) : undefined,
      onDelete: onDelete ? () => onDelete([actionPhotoId]) : undefined,
      onRepair: onRepair ? () => onRepair(actionPhotoId) : undefined,
      onStraighten: canStraighten
        ? onStraighten
          ? () => onStraighten([actionPhotoId])
          : () => void handleStraighten()
        : undefined,
      onRestoreStraighten:
        onRestoreStraighten && straightenBackupAvailable
          ? (_photoId) => {
              void (async () => {
                const ok = await onRestoreStraighten(actionPhotoId);
                if (ok) {
                  refreshDisplayedMedia({ hasEdits: false, straightenBackupAvailable: false });
                }
              })();
            }
          : undefined,
      onRevert: (_photoId) => {
        void (async () => {
          const ok = await confirmAsync({
            message: 'Revert to the original? All edits will be lost.',
            destructive: true,
          });
          if (!ok) return;
          const reverted = await api.revertEdits(actionPhotoId);
          if (!reverted) return;
          refreshDisplayedMedia({ hasEdits: false });
        })();
      },
    };
  }, [
    stillPhoto,
    actionPhotoId,
    onEdit,
    onShowSimilar,
    onAiAnalyze,
    markAnalyzing,
    onDownload,
    onSendToFolder,
    onDelete,
    onRepair,
    onStraighten,
    onRestoreStraighten,
    canStraighten,
    straightenBackupAvailable,
    handleStraighten,
    refreshDisplayedMedia,
  ]);

  const zoomPanHandlers = useMemo(
    () =>
      zoomPanEnabled
        ? {
            onWheel,
            onMouseDown,
            onMouseMove,
            onMouseUp,
            onMouseLeave,
            onTouchStart: (e: React.TouchEvent) => {
              onTouchStart(e);
              swipeNavigation.onTouchStart(e);
            },
            onTouchMove,
            onTouchEnd: (e: React.TouchEvent) => {
              onTouchEnd();
              swipeNavigation.onTouchEnd(e);
            },
            onTouchCancel: () => {
              onTouchCancel();
              swipeNavigation.onTouchCancel();
            },
            onDoubleClick,
          }
        : {},
    [
      zoomPanEnabled,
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
      swipeNavigation,
    ],
  );

  return {
    photo,
    actionPhotoId,
    displayPhoto,
    photoPath,
    tagMode,
    setTagMode,
    playbackFailed,
    setPlaybackFailed,
    isPlayable,
    isPhoto,
    isVideo,
    isAudio,
    canAnalyze,
    isAnalyzing,
    handleAnalyze,
    showOriginal,
    originalSrc,
    originalLoading,
    toggleOriginal,
    edited,
    zoom,
    resetView,
    zoomPanEnabled,
    zoomPanHandlers,
    stageCursor,
    transformStyle,
    actionHandlers,
    faceBoxesVisible,
    toggleFaceBoxes: faceBoxPreference === 'lightbox' ? toggleFaceBoxes : undefined,
    showStageTools: isPhoto && edited,
    canRotate,
    canStraighten,
    rotating,
    handleRotate,
    handleStraighten,
    resolveMediaUrl,
    mediaVersion,
    mediaCacheKey: stillPhoto ? photoMediaCacheVersion(stillPhoto, mediaVersion) : 0,
    isLivePhoto,
    motionVideoSrc,
  };
}

interface PhotoViewerShellHeaderProps {
  shell: PhotoViewerShellState;
  similarDistance?: number;
  position?: ReactNode;
  actions?: ReactNode;
  useCaption?: boolean;
}

export function PhotoViewerShellHeader({
  shell,
  similarDistance,
  position,
  actions,
  useCaption,
}: PhotoViewerShellHeaderProps) {
  return (
    <PhotoViewerHeader
      photo={shell.displayPhoto}
      similarDistance={similarDistance}
      useCaption={useCaption}
      position={position}
      actions={actions}
    />
  );
}

interface PhotoViewerShellInfoPanelProps {
  shell: PhotoViewerShellState;
  callbacks: Pick<
    PhotoViewerShellCallbacks,
    | 'onMetadataSaved'
    | 'onViewInMessages'
    | 'onRescanLocation'
    | 'onFilterPersonByName'
    | 'onFilterSceneTag'
  >;
  similarDistance?: number;
  tab: PreviewDetailsTab;
  onTabChange: (tab: PreviewDetailsTab) => void;
  compact?: boolean;
  embedMetadataOnSave?: boolean;
}

export function PhotoViewerShellInfoPanel({
  shell,
  callbacks,
  similarDistance,
  tab,
  onTabChange,
  compact,
  embedMetadataOnSave,
}: PhotoViewerShellInfoPanelProps) {
  const { onMetadataSaved, onViewInMessages, onRescanLocation, onFilterPersonByName, onFilterSceneTag } =
    callbacks;

  return (
    <PhotoInfoPanel
      photo={shell.displayPhoto}
      photoPath={shell.photoPath}
      similarDistance={similarDistance}
      tab={tab}
      onTabChange={onTabChange}
      canAnalyze={shell.canAnalyze}
      isAnalyzing={shell.isAnalyzing}
      onPersonClick={onFilterPersonByName}
      onSceneClick={onFilterSceneTag}
      onMetadataSaved={onMetadataSaved}
      embedMetadataOnSave={embedMetadataOnSave}
      onViewInMessages={onViewInMessages}
      onRescan={onRescanLocation}
      compact={compact}
    />
  );
}

interface PhotoViewerShellFaceOverlayProps {
  shell: PhotoViewerShellState;
  callbacks: Pick<PhotoViewerShellCallbacks, 'onFacesChanged'>;
  highlightFaceIds?: string[];
  hidden?: boolean;
  showBoxes?: boolean;
  skipInitialLoad?: boolean;
}

export function PhotoViewerShellFaceOverlay({
  shell,
  callbacks,
  highlightFaceIds,
  hidden,
  showBoxes,
  skipInitialLoad,
}: PhotoViewerShellFaceOverlayProps) {
  if (hidden || shell.showOriginal || !shell.actionPhotoId) return null;

  return (
    <FaceOverlay
      key={`${shell.actionPhotoId}-${shell.mediaCacheKey}`}
      photoId={shell.actionPhotoId}
      tagMode={shell.tagMode}
      onTagModeChange={shell.setTagMode}
      onNamed={callbacks.onFacesChanged}
      highlightFaceIds={highlightFaceIds}
      showBoxes={showBoxes}
      skipInitialLoad={skipInitialLoad}
    />
  );
}

interface PhotoViewerShellActionBarProps {
  shell: PhotoViewerShellState;
  surface: PhotoActionBarSurface;
  similarLoading?: boolean;
}

export function PhotoViewerShellActionBar({ shell, surface, similarLoading }: PhotoViewerShellActionBarProps) {
  return (
    <PhotoActionBar
      photo={shell.displayPhoto}
      isPlayable={shell.isPlayable}
      surface={surface}
      similarLoading={similarLoading}
      tagMode={shell.tagMode}
      onToggleTag={shell.isPhoto ? () => shell.setTagMode((v) => !v) : undefined}
      handlers={shell.actionHandlers}
    />
  );
}

interface PhotoViewerShellStageToolsProps {
  shell: PhotoViewerShellState;
  onExport?: (photoId: string) => void;
}

export function PhotoViewerShellStageTools({ shell, onExport }: PhotoViewerShellStageToolsProps) {
  if (!shell.showStageTools) return null;

  return (
    <>
      <button
        type="button"
        className={`button-secondary${shell.showOriginal ? ' active' : ''}`}
        disabled={shell.originalLoading}
        onClick={() => void shell.toggleOriginal()}
      >
        {shell.originalLoading ? 'Loading…' : shell.showOriginal ? 'Show edited' : 'Show original'}
      </button>
      {onExport && shell.actionPhotoId && (
        <button type="button" className="button-secondary" onClick={() => onExport(shell.actionPhotoId)}>
          Export
        </button>
      )}
    </>
  );
}
