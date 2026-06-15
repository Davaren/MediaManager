import { useCallback, useEffect, useMemo, useState } from 'react';
import { api } from '../../api';
import { isBackupPhoto } from '../../backupPhotos';
import type {
  GroupBy,
  KindFilter,
  ManagedLocation,
  PhotoSection,
  PhotoSummary,
  SortMode,
} from '../../shared/types';
import { loadLayoutPrefs, updateLayoutPrefs } from '../../shared/layoutPrefs';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../../shared/viewMode';
import { resolveSlideshowScope } from '../../shared/slideshow';
import { useResize } from '../../hooks/useResize';
import PhotoGrid from '../PhotoGrid';
import PreviewPane, { type PreviewPaneHandlers } from '../PreviewPane';
import ResizeHandle from '../ResizeHandle';
import SelectionBanner from '../SelectionBanner';
import LibraryToolbar from '../LibraryToolbar';
import type { CameraRollMediaActions } from './CameraRollPane';

interface Props {
  location: ManagedLocation;
  photoIds: string[];
  loadingPhotoIds?: boolean;
  error?: string | null;
  actions: CameraRollMediaActions;
}

export default function ConversationMediaPane({
  location,
  photoIds,
  loadingPhotoIds = false,
  error,
  actions,
}: Props) {
  const {
    locations,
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
  } = actions;

  const [sections, setSections] = useState<PhotoSection[]>([]);
  const [total, setTotal] = useState(0);
  const [querying, setQuerying] = useState(false);
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('month');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => loadViewMode());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [selectionAnchorId, setSelectionAnchorId] = useState<string | null>(null);
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);

  const layoutPrefs = loadLayoutPrefs();
  const previewResize = useResize({
    initial: layoutPrefs.previewWidth,
    min: 260,
    axis: 'horizontal',
    invert: true,
    onCommit: (previewWidth) => updateLayoutPrefs({ previewWidth }),
  });

  const photoIdsKey = useMemo(() => photoIds.join('\0'), [photoIds]);

  const refresh = useCallback(async () => {
    if (photoIds.length === 0) {
      setSections([]);
      setTotal(0);
      setQuerying(false);
      return;
    }
    setQuerying(true);
    try {
      const result = await api.queryPhotos({
        locationIds: [location.id],
        photoIds,
        kind: kindFilter,
        sort: sortMode,
        groupBy,
      });
      setSections(result.sections);
      setTotal(result.total);
    } finally {
      setQuerying(false);
    }
  }, [location.id, photoIds, kindFilter, sortMode, groupBy]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => api.onPhotosChanged(() => void refresh()), [refresh]);

  useEffect(() => {
    setSelectedIds(new Set());
    setSelectionAnchorId(null);
    setPreviewPhotoId(null);
  }, [photoIdsKey]);

  const visiblePhotoIds = useMemo(
    () => sections.flatMap((s) => s.photos.map((p) => p.id)),
    [sections],
  );

  const photosById = useMemo(() => {
    const map = new Map<string, PhotoSummary>();
    for (const section of sections) {
      for (const photo of section.photos) map.set(photo.id, photo);
    }
    return map;
  }, [sections]);

  const syncPreviewToSelection = useCallback(
    (photoId: string) => {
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
      if (modifiers.replace) {
        setSelectedIds(new Set([photo.id]));
        setSelectionAnchorId(photo.id);
        syncPreviewToSelection(photo.id);
        return;
      }

      if (modifiers.shift && selectionAnchorId) {
        const anchorIdx = visiblePhotoIds.indexOf(selectionAnchorId);
        if (anchorIdx >= 0) {
          const start = Math.min(anchorIdx, flatIndex);
          const end = Math.max(anchorIdx, flatIndex);
          setSelectedIds(new Set(visiblePhotoIds.slice(start, end + 1)));
        } else {
          setSelectedIds(new Set([photo.id]));
        }
        setSelectionAnchorId(photo.id);
        syncPreviewToSelection(photo.id);
        return;
      }

      if (modifiers.ctrl) {
        setSelectedIds((prev) => {
          const next = new Set(prev);
          if (next.has(photo.id)) next.delete(photo.id);
          else next.add(photo.id);
          return next;
        });
        setSelectionAnchorId(photo.id);
        syncPreviewToSelection(photo.id);
        return;
      }

      setSelectedIds(new Set([photo.id]));
      setSelectionAnchorId(photo.id);
      syncPreviewToSelection(photo.id);
    },
    [selectionAnchorId, visiblePhotoIds, syncPreviewToSelection],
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

  const isLoading = (loadingPhotoIds && photoIds.length === 0) || (querying && total === 0);

  const countLabel = (() => {
    const suffix = loadingPhotoIds ? '+' : '';
    const noun = total === 1 ? 'item' : 'items';
    if (isLoading) return 'Loading media…';
    return `${total.toLocaleString()} ${noun}${suffix}`;
  })();

  const bodyContent = (() => {
    if (isLoading) {
      return <div className="phone-empty">Loading media…</div>;
    }
    if (photoIds.length === 0) {
      return (
        <div className="empty-state empty-state-filtered">
          <h2>No media in this conversation</h2>
          <p>Attachments without a linked library entry are not shown here.</p>
        </div>
      );
    }
    if (total === 0) {
      return (
        <div className="empty-state empty-state-filtered">
          <h2>No matching media</h2>
          <p>Nothing matches the current filters.</p>
        </div>
      );
    }
    return (
      <PhotoGrid
        sections={sections}
        viewMode={viewMode}
        selectedPhotoId={selectionAnchorId}
        selectedIds={selectedIds}
        onPreview={openPreview}
        onOpen={(id) => onOpenLightbox(id, visiblePhotoIds)}
        onSelect={handlePhotoSelect}
        onEdit={onEdit}
        onShowSimilar={onShowSimilar}
        onSendToFolder={onSendToFolder}
        onAiAnalyze={onAiAnalyze}
        onSlideshow={total > 1 || selectedIds.size > 1 ? startSlideshowFromContext : undefined}
        onViewInMessages={onViewInMessages}
        onDownloadBackup={onDownloadBackup}
        isDownloadablePhoto={isDownloadable}
        isDeletablePhoto={() => false}
      />
    );
  })();

  return (
    <div className="phone-conversation-media">
      {error && <div className="phone-error">{error}</div>}
      <LibraryToolbar
        viewMode={viewMode}
        onViewModeChange={handleViewMode}
        kindFilter={kindFilter}
        onKindFilterChange={setKindFilter}
        groupBy={groupBy}
        onGroupByChange={setGroupBy}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        previewPanel={{ open: previewPanelOpen, onToggle: togglePreviewPanel }}
        aria-label="Conversation media controls"
        startSlot={
          selectedIds.size > 0 ? (
            <SelectionBanner
              count={selectedIds.size}
              copyOnly
              onSendToFolder={() => onSendToFolder([...selectedIds])}
              onDownload={() => onDownloadBackup([...selectedIds])}
              onClear={clearSelection}
            />
          ) : (
            <span className="count-pill">{countLabel}</span>
          )
        }
      />

      <div className="library-body">
        {bodyContent}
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
                handlers={{
                  onNavigate: setPreviewPhotoId,
                  onOpenFullscreen: () => onOpenLightbox(previewPhoto.id, visiblePhotoIds),
                  onClose: closePreview,
                  onEdit,
                  onShowSimilar,
                  onMetadataSaved: () => void refresh(),
                  onFacesChanged,
                  onViewInMessages,
                  onRescanLocation: (id) => void api.rescanLocation(id),
                  onDownload: onDownloadBackup,
                  onAiAnalyze: (id) => onAiAnalyze([id]),
                  onSendToFolder,
                } satisfies PreviewPaneHandlers}
              />
            ) : (
              <aside className="preview-pane preview-pane-empty">
                <div className="preview-header">
                  <span className="preview-filename">Preview</span>
                  <button className="icon-button" title="Close preview" onClick={closePreview}>
                    ✕
                  </button>
                </div>
                <p className="preview-empty-message">Select media to preview</p>
              </aside>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
