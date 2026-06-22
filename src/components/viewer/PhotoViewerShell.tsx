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
import { effectiveMediaKind, isFaceAnalyzableMedia, isPlayableMedia } from '../../shared/mediaKind';
import { supportsImageStraighten } from '../../platform';
import type { PhoneMessageLink, PhotoSummary, RotateDirection } from '../../shared/types';
import type { PhotoActionHandlers } from '../../shared/photoActions';
import type { PhotoActionBarSurface } from '../PhotoActionBar';
import FaceOverlay from '../FaceOverlay';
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
  keyboard: Omit<
    PhotoViewerKeyboardHandlers,
    'onZoomIn' | 'onZoomOut' | 'onZoomReset' | 'onToggleTag' | 'onAnalyze'
  >;
}

export interface PhotoViewerShellState {
  photo: PhotoSummary | undefined;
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
    if (!photo) return;
    evictPhotoMediaCaches(photo.id);
    setMediaVersion(bumpPhotoMediaCacheVersion());
  }, [photo]);

  const refreshDisplayedMedia = useCallback(
    (opts?: { resetView?: boolean; hasEdits?: boolean; straightenBackupAvailable?: boolean }) => {
      if (!photo) return;
      if (opts?.resetView !== false) resetView();
      bustDisplayedMediaCache();
      if (opts?.hasEdits !== undefined && trackEdits) setHasEdits(opts.hasEdits);
      if (opts?.straightenBackupAvailable !== undefined) {
        setStraightenBackupAvailable(opts.straightenBackupAvailable);
      }
      onFacesChanged?.();
      onMetadataSaved?.();
    },
    [photo, resetView, bustDisplayedMediaCache, trackEdits, onFacesChanged, onMetadataSaved],
  );

  const isPlayable = photo ? isPlayableMedia(photo) : false;
  const isPhoto = photo ? effectiveMediaKind(photo) === 'photo' : false;
  const isVideo = photo ? effectiveMediaKind(photo) === 'video' : false;
  const isAudio = photo ? effectiveMediaKind(photo) === 'audio' : false;
  const canAnalyze = isFaceAnalyzableMedia(photo) && !!onAiAnalyze && !!photo;
  const canRotate = isPhoto && !isPlayable && !!photo;
  const canStraighten =
    !!photo && canRotate && supportsImageStraighten() && isRepairablePhoto(photo);
  const edited = !!(photo && (trackEdits ? hasEdits || photo.hasEdits : photo.hasEdits));
  const displayPhoto = photo ? (trackEdits ? { ...photo, hasEdits: edited } : photo) : ({} as PhotoSummary);
  const isLivePhoto = !!(photo?.isLivePhoto);
  const motionVideoSrc = useMemo(() => {
    if (!photo?.isLivePhoto || zoomPanBlocked) return null;
    if (photo.livePhotoCompanionId) return mediaUrl(photo.livePhotoCompanionId);
    return mediaMotionUrl(photo.id);
  }, [photo, zoomPanBlocked]);

  const { isAnalyzing, markAnalyzing } = usePhotoAnalysisProgress(
    canAnalyze && photo ? photo.id : undefined,
  );
  const { showOriginal, originalSrc, loading: originalLoading, toggleOriginal } = useOriginalCompare(
    photo?.id ?? '',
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
    if (!onAiAnalyze || !photo) return;
    markAnalyzing(photo.id);
    onAiAnalyze(photo.id);
  }, [onAiAnalyze, markAnalyzing, photo]);

  const handleRotate = useCallback(
    async (direction: RotateDirection) => {
      if (!photo || !canRotate || rotating) return;
      setRotating(true);
      try {
        const ok = await api.rotatePhoto(photo.id, direction);
        if (!ok) return;
        refreshDisplayedMedia({ hasEdits: true });
      } catch (err) {
        toastError(String(err instanceof Error ? err.message : err));
      } finally {
        setRotating(false);
      }
    },
    [photo, canRotate, rotating, refreshDisplayedMedia],
  );

  const handleStraighten = useCallback(async () => {
    if (!photo || !canRotate || rotating) return;
    setRotating(true);
    try {
      const result = await api.straightenPhoto(photo.id);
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
  }, [photo, canRotate, rotating, refreshDisplayedMedia]);

  const resolveMediaUrl = useCallback(
    (photoId: string, overrideSrc?: string | null) => {
      if (overrideSrc) return overrideSrc;
      if (!photo) return mediaDisplayUrl(photoId);
      const version = photoMediaCacheVersion(photo, mediaVersion);
      return mediaDisplayUrl(photoId, version);
    },
    [mediaVersion, photo],
  );

  useEffect(() => {
    if (deferSideEffectLoads || !photo || !canStraighten) {
      setStraightenBackupAvailable(false);
      return;
    }
    void api.hasStraightenBackup(photo.id).then(setStraightenBackupAvailable);
  }, [photo?.id, photo?.mtimeMs, canStraighten, deferSideEffectLoads]);

  useEffect(() => {
    if (deferSideEffectLoads || !photo) {
      setHasEdits(false);
      return;
    }
    if (trackEdits && isPhoto) {
      void api.hasEdits(photo.id).then(setHasEdits);
    } else {
      setHasEdits(false);
    }
  }, [photo?.id, isPhoto, trackEdits, photo, deferSideEffectLoads]);

  useEffect(() => {
    if (deferSideEffectLoads || !photo) {
      setPhotoPath(null);
      return;
    }
    void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
  }, [photo?.id, deferSideEffectLoads]);

  useEffect(() => {
    if (!photo) return;
    setPlaybackFailed(false);
    setTagMode(false);
    setMediaVersion(0);
    photoRevisionRef.current = null;
    if (resetViewOnPhotoChange) resetView();
  }, [photo?.id, resetView, resetViewOnPhotoChange]);

  useEffect(() => {
    if (!photo) return;
    const revision = photoDisplayRevision(photo);
    const prev = photoRevisionRef.current;
    photoRevisionRef.current = revision;
    if (prev !== null && prev !== revision) {
      bustDisplayedMediaCache();
    }
  }, [
    photo,
    photo?.mtimeMs,
    photo?.editUpdatedAt,
    photo?.hasEdits,
    photo?.width,
    photo?.height,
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
    if (!photo) return {};
    return {
      onEdit,
      onShowSimilar: onShowSimilar ? () => onShowSimilar(photo, { keepViewer: true }) : undefined,
      onAiAnalyze: onAiAnalyze
        ? () => {
            markAnalyzing(photo.id);
            onAiAnalyze(photo.id);
          }
        : undefined,
      onDownload: photo.fromBackup && onDownload ? () => onDownload([photo.id]) : undefined,
      onSendToFolder: onSendToFolder ? () => onSendToFolder([photo.id]) : undefined,
      onDelete: onDelete ? () => onDelete([photo.id]) : undefined,
      onRepair,
      onStraighten: canStraighten
        ? onStraighten
          ? () => onStraighten([photo.id])
          : () => void handleStraighten()
        : undefined,
      onRestoreStraighten:
        onRestoreStraighten && straightenBackupAvailable
          ? (photoId) => {
              void (async () => {
                const ok = await onRestoreStraighten(photoId);
                if (ok) {
                  refreshDisplayedMedia({ hasEdits: false, straightenBackupAvailable: false });
                }
              })();
            }
          : undefined,
      onRevert: (photoId) => {
        void (async () => {
          const ok = await confirmAsync({
            message: 'Revert to the original? All edits will be lost.',
            destructive: true,
          });
          if (!ok) return;
          const reverted = await api.revertEdits(photoId);
          if (!reverted) return;
          refreshDisplayedMedia({ hasEdits: false });
        })();
      },
    };
  }, [
    photo,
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
    mediaCacheKey: photo ? photoMediaCacheVersion(photo, mediaVersion) : 0,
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
      photo={shell.photo!}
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
  if (hidden || shell.showOriginal || !shell.photo) return null;

  return (
    <FaceOverlay
      key={`${shell.photo.id}-${shell.mediaCacheKey}`}
      photoId={shell.photo.id}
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
      {onExport && shell.photo && (
        <button type="button" className="button-secondary" onClick={() => onExport(shell.photo!.id)}>
          Export
        </button>
      )}
    </>
  );
}
