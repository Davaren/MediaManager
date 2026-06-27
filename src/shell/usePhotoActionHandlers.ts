import { useCallback, useMemo } from 'react';
import { api } from '../api';
import type { PhotoGridHostActions } from '../shared/photoGridActions';
import type { PhoneMessageLink, PhotoSummary } from '../shared/types';

/**
 * The primitive photo-action callbacks owned by the host component. The hook composes these
 * into the per-surface handler objects so the wiring lives in one place instead of being
 * duplicated across the preview pane, photo grid, camera roll, and lightbox.
 */
export interface PhotoActionPrimitives {
  openEditor: (photo: PhotoSummary) => Promise<void>;
  exportToEditor: (id: string) => void;
  showSimilar: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => Promise<void>;
  openSendToFolder: (ids: string[]) => void;
  analyzePhotos: (ids: string[]) => void;
  repairPhoto: (photoId: string) => void;
  straightenPhotos: (photoIds: string[]) => void;
  restoreStraightenPhoto: (photoId: string) => Promise<boolean>;
  deleteSelectedPhotos: (ids: string[]) => void;
  downloadBackupPhotos: (photoIds: string[]) => Promise<void>;
  openMessageFromPhoto: (link: PhoneMessageLink) => void;
  filterByPersonName: (name: string) => Promise<void>;
  filterBySceneTag: (tag: string) => void;
  startSlideshowFullscreen: (startAtId: string, scopedIds: string[]) => void;
}

export function usePhotoActionHandlers(primitives: PhotoActionPrimitives) {
  const {
    openEditor,
    exportToEditor,
    showSimilar,
    openSendToFolder,
    analyzePhotos,
    repairPhoto,
    straightenPhotos,
    restoreStraightenPhoto,
    deleteSelectedPhotos,
    downloadBackupPhotos,
    openMessageFromPhoto,
    filterByPersonName,
    filterBySceneTag,
    startSlideshowFullscreen,
  } = primitives;

  // Wrapped variants reused across surfaces (single-photo analyze, fire-and-forget download, etc.).
  const downloadBackup = useCallback(
    (ids: string[]) => void downloadBackupPhotos(ids),
    [downloadBackupPhotos],
  );
  const analyzeSingle = useCallback((id: string) => analyzePhotos([id]), [analyzePhotos]);
  const straightenIds = useCallback((ids: string[]) => straightenPhotos(ids), [straightenPhotos]);

  const personPhotoPreviewHandlers = useMemo(
    () => ({
      onEdit: openEditor,
      onShowSimilar: showSimilar,
      onMetadataSaved: undefined,
      onFacesChanged: () => {},
      onViewInMessages: openMessageFromPhoto,
      onRescanLocation: (id: string) => void api.rescanLocation(id),
      onDownload: downloadBackup,
      onAiAnalyze: analyzeSingle,
      onSendToFolder: openSendToFolder,
      onDelete: deleteSelectedPhotos,
      onRepair: repairPhoto,
      onStraighten: straightenIds,
      onFilterPersonByName: filterByPersonName,
      onFilterSceneTag: filterBySceneTag,
      onExport: exportToEditor,
    }),
    [
      openEditor,
      showSimilar,
      openMessageFromPhoto,
      downloadBackup,
      analyzeSingle,
      openSendToFolder,
      deleteSelectedPhotos,
      repairPhoto,
      straightenIds,
      filterByPersonName,
      filterBySceneTag,
      exportToEditor,
    ],
  );

  const photoGridHostActions = useMemo(
    (): PhotoGridHostActions => ({
      onEdit: openEditor,
      onShowSimilar: showSimilar,
      onSendToFolder: openSendToFolder,
      onAiAnalyze: analyzePhotos,
      onRepair: repairPhoto,
      onStraighten: straightenPhotos,
      onRestoreStraighten: restoreStraightenPhoto,
      onDeleteSelected: deleteSelectedPhotos,
      onSlideshow: (scopeIds, startAtId) => startSlideshowFullscreen(startAtId, scopeIds),
      onViewInMessages: openMessageFromPhoto,
      onDownloadBackup: downloadBackup,
      onExport: exportToEditor,
    }),
    [
      openEditor,
      showSimilar,
      openSendToFolder,
      analyzePhotos,
      repairPhoto,
      straightenPhotos,
      restoreStraightenPhoto,
      deleteSelectedPhotos,
      startSlideshowFullscreen,
      openMessageFromPhoto,
      downloadBackup,
      exportToEditor,
    ],
  );

  return {
    downloadBackup,
    analyzeSingle,
    straightenIds,
    personPhotoPreviewHandlers,
    photoGridHostActions,
  };
}
