import { useCallback, useEffect, useMemo, useState, type CSSProperties, type ReactNode } from 'react';
import { api } from '../../api';
import { mediaDisplayUrl, photoMediaCacheVersion } from '../../mediaUrls';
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
import { isRepairablePhoto } from '../../shared/imageRepair';
import { effectiveMediaKind, isPlayableMedia } from '../../shared/mediaKind';
import { supportsImageStraighten } from '../../platform';
import type { PhoneMessageLink, PhotoSummary, RotateDirection } from '../../shared/types';
import type { PhotoActionHandlers } from '../../shared/photoActions';
import type { PhotoActionBarSurface } from '../PhotoActionBar';
import FaceOverlay from '../FaceOverlay';
import PhotoActionBar from '../PhotoActionBar';
import PhotoInfoPanel from './PhotoInfoPanel';
import PhotoViewerHeader from './PhotoViewerHeader';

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
}

export function usePhotoViewerShell({
  photo,
  callbacks,
  highlightFaceIds,
  trackEdits = false,
  resetViewOnPhotoChange = false,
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
    onExport,
    onFilterPersonByName,
    onFilterSceneTag,
  } = callbacks;

  const [hasEdits, setHasEdits] = useState(false);
  const [photoPath, setPhotoPath] = useState<string | null>(null);
  const [tagMode, setTagMode] = useState(false);
  const [playbackFailed, setPlaybackFailed] = useState(false);
  const [showFaceBoxes, setShowFaceBoxes] = useState(
    () => faceBoxPreference === 'lightbox' && loadLayoutPrefs().lightboxShowFaceBoxes,
  );
  const [rotating, setRotating] = useState(false);
  const [mediaVersion, setMediaVersion] = useState(0);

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

  const isPlayable = photo ? isPlayableMedia(photo) : false;
  const isPhoto = photo ? effectiveMediaKind(photo) === 'photo' : false;
  const isVideo = photo ? effectiveMediaKind(photo) === 'video' : false;
  const isAudio = photo ? effectiveMediaKind(photo) === 'audio' : false;
  const canAnalyze = isPhoto && !!onAiAnalyze && !!photo;
  const canRotate = isPhoto && !isPlayable && !!photo;
  const canStraighten =
    !!photo && canRotate && supportsImageStraighten() && isRepairablePhoto(photo);
  const edited = !!(photo && (trackEdits ? hasEdits || photo.hasEdits : photo.hasEdits));
  const displayPhoto = photo ? (trackEdits ? { ...photo, hasEdits: edited } : photo) : ({} as PhotoSummary);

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
        resetView();
        setMediaVersion((v) => v + 1);
        if (trackEdits) setHasEdits(true);
        onFacesChanged?.();
        onMetadataSaved?.();
      } finally {
        setRotating(false);
      }
    },
    [photo, canRotate, rotating, resetView, trackEdits, onFacesChanged, onMetadataSaved],
  );

  const handleStraighten = useCallback(async () => {
    if (!photo || !canRotate || rotating) return;
    setRotating(true);
    try {
      const result = await api.straightenPhoto(photo.id);
      if (result.ok) {
        toastSuccess('Photo straightened');
        resetView();
        setMediaVersion((v) => v + 1);
        if (trackEdits) setHasEdits(true);
        onFacesChanged?.();
        onMetadataSaved?.();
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
  }, [photo, canRotate, rotating, resetView, trackEdits, onFacesChanged, onMetadataSaved]);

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
    if (!photo) {
      setHasEdits(false);
      return;
    }
    if (trackEdits && isPhoto) {
      void api.hasEdits(photo.id).then(setHasEdits);
    } else {
      setHasEdits(false);
    }
  }, [photo?.id, isPhoto, trackEdits, photo]);

  useEffect(() => {
    if (!photo) {
      setPhotoPath(null);
      return;
    }
    void api.getPhoto(photo.id).then((full) => setPhotoPath(full?.path ?? null));
  }, [photo?.id]);

  useEffect(() => {
    if (!photo) return;
    setPlaybackFailed(false);
    setTagMode(false);
    setMediaVersion(0);
    if (resetViewOnPhotoChange) resetView();
  }, [photo?.id, resetView, resetViewOnPhotoChange]);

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
      onRevert: (photoId) => {
        void (async () => {
          const ok = await confirmAsync({
            message: 'Revert to the original? All edits will be lost.',
            destructive: true,
          });
          if (!ok) return;
          await api.revertEdits(photoId);
          if (trackEdits) setHasEdits(false);
          onMetadataSaved?.();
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
    canStraighten,
    handleStraighten,
    onMetadataSaved,
    trackEdits,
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
}

export function PhotoViewerShellInfoPanel({
  shell,
  callbacks,
  similarDistance,
  tab,
  onTabChange,
  compact,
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
}

export function PhotoViewerShellFaceOverlay({
  shell,
  callbacks,
  highlightFaceIds,
  hidden,
  showBoxes,
}: PhotoViewerShellFaceOverlayProps) {
  if (hidden || shell.showOriginal || !shell.photo) return null;

  return (
    <FaceOverlay
      photoId={shell.photo.id}
      tagMode={shell.tagMode}
      onTagModeChange={shell.setTagMode}
      onNamed={callbacks.onFacesChanged}
      highlightFaceIds={highlightFaceIds}
      showBoxes={showBoxes}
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
