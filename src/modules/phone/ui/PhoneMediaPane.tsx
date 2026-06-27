import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api } from '../../../api';
import { isBackupPhoto } from '../../../backupPhotos';
import type {
  BackupMediaSource,
  GroupBy,
  KindFilter,
  ManagedLocation,
  PhoneMessageLink,
  PhotoSummary,
  SortMode,
} from '../../../shared/types';
import { loadLayoutPrefs, PREVIEW_PANEL_MAX_WIDTH, PREVIEW_PANEL_MIN_WIDTH, updateLayoutPrefs } from '../../../shared/layoutPrefs';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../../../shared/viewMode';
import { isSubscriberSkipped } from '../../../orchestration/bypass';
import { resolveSlideshowScope } from '../../../shared/slideshow';
import { useResize } from '../../../hooks/useResize';
import { useLibraryGrid, libraryGridLoadedScopeIds, libraryGridPhotoIdsInFlatRange } from '@kernel/library-grid';
import { normalizeLivePhotoSelectionId, normalizeLivePhotoSelectionIds } from '../../../shared/livePhotoView';
import WindowedMediaGrid from '../../../components/WindowedMediaGrid';
import PreviewPane, { type PreviewPaneHandlers } from '../../../components/PreviewPane';
import ResizeHandle from '../../../components/ResizeHandle';
import SelectionActionBar from '../../../components/SelectionActionBar';
import { LibraryToolbar } from '@modules/library';

export interface PhoneMediaPaneHandlers {
  onOpenLightbox: (photoId: string, scopeIds: string[]) => void;
  onStartSlideshow: (startAtId: string, scopeIds: string[], seconds?: number) => void;
  onEdit: (photo: PhotoSummary) => void;
  onShowSimilar: (photo: PhotoSummary) => void;
  similarLoading?: boolean;
  onSendToFolder: (photoIds: string[]) => void;
  onAiAnalyze: (photoIds: string[]) => void;
  onDownloadBackup: (photoIds: string[]) => void;
  onViewInMessages: (link: PhoneMessageLink) => void;
  onFacesChanged: () => void;
}

export interface PhoneMediaPaneProps {
  className?: string;
  locationId: string;
  locations: ManagedLocation[];
  handlers: PhoneMediaPaneHandlers;
  backupSource?: BackupMediaSource;
  /** Fixed kind for queries; omit to allow user-controlled kind filter. */
  kind?: KindFilter;
  photoIds?: string[];
  loadingPhotoIds?: boolean;
  error?: string | null;
  ariaLabel: string;
  showKindFilter?: boolean;
  enablePreviewSendToFolder?: boolean;
  previewEmptyMessage: string;
  renderCountLabel: (ctx: {
    total: number;
    isLoading: boolean;
    loadingPhotoIds: boolean;
  }) => string;
  renderEmptyBody: (ctx: {
    total: number;
    isLoading: boolean;
    photoIds: string[];
    loadingPhotoIds: boolean;
  }) => ReactNode | null;
}

export default function PhoneMediaPane({
  className,
  locationId,
  locations,
  handlers,
  backupSource,
  kind: fixedKind,
  photoIds: photoIdsProp,
  loadingPhotoIds = false,
  error,
  ariaLabel,
  showKindFilter = false,
  enablePreviewSendToFolder = false,
  previewEmptyMessage,
  renderCountLabel,
  renderEmptyBody,
}: PhoneMediaPaneProps) {
  const {
    onOpenLightbox,
    onStartSlideshow,
    onEdit,
    onShowSimilar,
    similarLoading,
    onSendToFolder,
    onAiAnalyze,
    onDownloadBackup,
    onViewInMessages,
    onFacesChanged,
  } = handlers;

  const photoIds = photoIdsProp ?? [];

  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('month');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => loadViewMode());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);

  const [layoutPrefs] = useState(() => loadLayoutPrefs());
  const previewResize = useResize({
    initial: layoutPrefs.previewWidth,
    min: PREVIEW_PANEL_MIN_WIDTH,
    max: PREVIEW_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });

  const photoIdsKey = useMemo(() => photoIds.join('\0'), [photoIds]);
  const queryKind = fixedKind ?? kindFilter;
  const isPhotoIdsMode = photoIdsProp !== undefined;

  const queryOptions = useMemo(
    () => ({
      locationIds: [locationId],
      ...(isPhotoIdsMode ? { photoIds } : { backupSource }),
      kind: queryKind,
      sort: sortMode,
      groupBy,
    }),
    [locationId, backupSource, photoIds, queryKind, sortMode, groupBy, isPhotoIdsMode],
  );

  const queryEnabled = !isPhotoIdsMode || photoIds.length > 0;
  const libraryGrid = useLibraryGrid(queryOptions, queryEnabled);

  const visiblePhotoIds = useMemo(
    () => libraryGridLoadedScopeIds(libraryGrid.getLoadedScopeIds),
    [libraryGrid.getPhotoAt, libraryGrid.total, libraryGrid.loadedCount],
  );

  useEffect(() => {
    if (!isPhotoIdsMode) return;
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
    setPreviewPhotoId(null);
  }, [photoIdsKey, isPhotoIdsMode]);

  const photosById = useMemo(() => {
    const map = new Map<string, PhotoSummary>();
    for (let i = 0; i < libraryGrid.total; i++) {
      const photo = libraryGrid.getPhotoAt(i);
      if (photo) map.set(photo.id, photo);
    }
    return map;
  }, [libraryGrid.getPhotoAt, libraryGrid.total, libraryGrid.loadedCount]);

  const findPhotoFlatIndex = useCallback(
    (photoId: string) => {
      for (let i = 0; i < libraryGrid.total; i++) {
        const cell = libraryGrid.getPhotoAt(i);
        if (cell?.id === photoId) return i;
      }
      return -1;
    },
    [libraryGrid.getPhotoAt, libraryGrid.total, libraryGrid.loadedCount],
  );

  const resolvePhotoById = useCallback(
    (id: string) => photosById.get(id),
    [photosById],
  );

  const resolveSelectionId = useCallback(
    (photo: PhotoSummary) => normalizeLivePhotoSelectionId(photo, photo.id, resolvePhotoById),
    [resolvePhotoById],
  );

  const syncPreviewToSelection = useCallback(
    (photoId: string) => {
      if (isSubscriberSkipped('selectionPreviewSync')) return;
      if (!previewPanelOpen) return;
      setPreviewPhotoId(photoId);
    },
    [previewPanelOpen],
  );

  const handlePhotoSelect = useCallback(
    (
      photo: PhotoSummary,
      flatIndex: number,
      modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
    ) => {
      const selectionId = normalizeLivePhotoSelectionId(photo, photo.id, resolvePhotoById);

      if (modifiers.replace) {
        setSelectedIds(new Set([selectionId]));
        setSelectionAnchorId(selectionId);
        syncPreviewToSelection(selectionId);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorId = normalizeLivePhotoSelectionId(
          resolvePhotoById(selectionAnchorId),
          selectionAnchorId,
          resolvePhotoById,
        );
        const anchorIdx = findPhotoFlatIndex(anchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          void libraryGrid.ensureLoadedIndex(end);
          const nextIds = normalizeLivePhotoSelectionIds(
            libraryGridPhotoIdsInFlatRange(libraryGrid.getPhotoAt, start, end),
            resolvePhotoById,
          );
          setSelectedIds(new Set(nextIds));
        } else {
          setSelectedIds(new Set([selectionId]));
        }
        setSelectionAnchorId(selectionId);
        syncPreviewToSelection(selectionId);
        return;
      }

      if (modifiers.ctrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(selectionId)) next.delete(selectionId);
          else next.add(selectionId);
          return next;
        });
        setSelectionAnchorId(selectionId);
        syncPreviewToSelection(selectionId);
        return;
      }

      setSelectedIds(new Set([selectionId]));
      setSelectionAnchorId(selectionId);
      syncPreviewToSelection(selectionId);
    },
    [selectionAnchorId, findPhotoFlatIndex, libraryGrid.getPhotoAt, libraryGrid.ensureLoadedIndex, syncPreviewToSelection, resolvePhotoById],
  );

  const clearSelection = useCallback(() => {
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
  }, []);

  const openPreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId);
    setPreviewPanelOpen(true);
    updateLayoutPrefs({ previewPanelOpen: true });
  }, []);

  const closePreview = useCallback(() => {
    setPreviewPanelOpen(false);
    updateLayoutPrefs({ previewPanelOpen: false });
  }, []);

  const togglePreviewPanel = useCallback(() => {
    setPreviewPanelOpen((open) => {
      const next = !open;
      if (next) {
        setPreviewPhotoId((current) => {
          if (current) return current;
          if (selectionAnchorId) return selectionAnchorId;
          if (selectedIds.size > 0) return [...selectedIds][0];
          return current;
        });
      }
      updateLayoutPrefs({ previewPanelOpen: next });
      return next;
    });
  }, [selectionAnchorId, selectedIds]);

  const handleViewMode = useCallback((mode: LibraryViewMode) => {
    setViewMode(mode);
    saveViewMode(mode);
  }, []);

  const orderPhotoIds = useCallback(
    (ids: string[]) => {
      const scope = new Set(ids);
      return visiblePhotoIds.filter((id) => scope.has(id));
    },
    [visiblePhotoIds],
  );

  const startSlideshowFromContext = useCallback(
    (scopedIds: string[], startAtId: string) => {
      const { startId, scopeIds } = resolveSlideshowScope(
        startAtId,
        visiblePhotoIds,
        scopedIds,
        selectedIds.size,
        selectedIds.size > 1 ? orderPhotoIds : undefined,
      );
      if (scopeIds.length < 2) return;
      onStartSlideshow(startId, scopeIds);
    },
    [selectedIds.size, orderPhotoIds, visiblePhotoIds, onStartSlideshow],
  );

  const previewPhoto = previewPhotoId ? photosById.get(previewPhotoId) : undefined;
  const previewIndex = previewPhotoId ? visiblePhotoIds.indexOf(previewPhotoId) : -1;
  const previewNavIds =
    previewIndex >= 0 ? visiblePhotoIds : previewPhotoId ? [previewPhotoId] : [];
  const previewNavIndex = previewIndex >= 0 ? previewIndex : 0;

  const isDownloadable = useCallback(
    (photo: PhotoSummary) => isBackupPhoto(photo, locations),
    [locations],
  );

  const isLoading =
    isPhotoIdsMode &&
    ((loadingPhotoIds && photoIds.length === 0) || (libraryGrid.loading && libraryGrid.total === 0));

  const countLabel = renderCountLabel({ total: libraryGrid.total, isLoading, loadingPhotoIds });

  const emptyBody = renderEmptyBody({
    total: libraryGrid.total,
    isLoading,
    photoIds,
    loadingPhotoIds,
  });

  const previewHandlers = {
    onNavigate: setPreviewPhotoId,
    onOpenFullscreen: () => onOpenLightbox(previewPhoto!.id, visiblePhotoIds),
    onClose: closePreview,
    onEdit,
    onShowSimilar,
    onMetadataSaved: async () => {
      if (!previewPhoto) return;
      const updated = await api.getPhoto(previewPhoto.id);
      if (updated) {
        libraryGrid.applyPatch([
          {
            ...updated,
            hasEdits: updated.hasEdits,
          } as PhotoSummary,
        ]);
      }
    },
    onFacesChanged,
    onViewInMessages,
    onRescanLocation: (id) => void api.rescanLocation(id),
    onDownload: onDownloadBackup,
    onAiAnalyze: (id) => onAiAnalyze([id]),
    ...(enablePreviewSendToFolder ? { onSendToFolder } : {}),
  } satisfies PreviewPaneHandlers;

  return (
    <div className={className}>
      {error && <div className="phone-error">{error}</div>}
      <LibraryToolbar
        viewMode={viewMode}
        onViewModeChange={handleViewMode}
        {...(showKindFilter
          ? { kindFilter, onKindFilterChange: setKindFilter }
          : {})}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        previewPanel={{ open: previewPanelOpen, onToggle: togglePreviewPanel }}
        aria-label={ariaLabel}
        startSlot={
          selectedIds.size === 0 ? (
            <span className="count-pill">{countLabel}</span>
          ) : null
        }
      />

      {selectedIds.size > 0 ? (
        <SelectionActionBar
          count={selectedIds.size}
          copyOnly
          onSendToFolder={() => onSendToFolder([...selectedIds])}
          onDownload={() => onDownloadBackup([...selectedIds])}
          onClear={clearSelection}
        />
      ) : null}

      <div className="library-body">
        {emptyBody ?? (
          <WindowedMediaGrid
            queryOptions={queryOptions}
            enabled={queryEnabled}
            store={libraryGrid}
            viewMode={viewMode}
            selectedPhotoId={selectionAnchorId}
            selectedIds={selectedIds}
            resolveSelectionId={resolveSelectionId}
            onPreview={openPreview}
            onOpen={(id) => onOpenLightbox(id, visiblePhotoIds)}
            onSelect={handlePhotoSelect}
            onEdit={onEdit}
            onShowSimilar={onShowSimilar}
            onSendToFolder={onSendToFolder}
            onAiAnalyze={onAiAnalyze}
            onSlideshow={
              libraryGrid.total > 1 || selectedIds.size > 1 ? startSlideshowFromContext : undefined
            }
            onViewInMessages={onViewInMessages}
            onDownloadBackup={onDownloadBackup}
            isDownloadablePhoto={isDownloadable}
            isDeletablePhoto={() => false}
          />
        )}
        {previewPanelOpen && (
          <div className="preview-pane-wrap" style={{ width: previewResize.size }}>
            <ResizeHandle
              axis="horizontal"
              edge="start"
              label="Resize preview panel"
              onPointerDown={previewResize.onPointerDown}
            />
            {previewPhoto ? (
              <PreviewPane
                photo={previewPhoto}
                index={previewNavIndex}
                total={previewNavIds.length}
                photoIds={previewNavIds}
                similarLoading={similarLoading}
                handlers={previewHandlers}
              />
            ) : (
              <aside className="preview-pane preview-pane-empty">
                <div className="preview-header">
                  <span className="preview-filename">Preview</span>
                  <button className="icon-button" title="Close preview" onClick={closePreview}>
                    ✕
                  </button>
                </div>
                <p className="preview-empty-message">{previewEmptyMessage}</p>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
