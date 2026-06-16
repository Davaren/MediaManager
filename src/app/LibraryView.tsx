import { useCallback, useMemo } from 'react';
import PhotoGrid from '../components/PhotoGrid';
import PreviewPane from '../components/PreviewPane';
import PreviewSheet from '../components/PreviewSheet';
import SelectionActionBar from '../components/SelectionActionBar';
import LibraryToolbar from '../components/LibraryToolbar';
import ResizeHandle from '../components/ResizeHandle';
import ViewLoading from '../components/ViewLoading';
import { ToolbarGroup } from '../components/ui/Toolbar';
import { useViewport } from '../hooks/useViewport';
import { isCompactLayout } from '../platform';
import { api } from '../api';
import { isBackupPhoto } from '../backupPhotos';
import { locationDisplayName } from '../format';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  ManagedLocation,
  PhotoSummary,
  SectionBoundary,
  SortMode,
} from '../shared/types';
import type { LibraryViewMode } from '../shared/viewMode';

function isDownloadableBackupPhoto(
  photo: PhotoSummary | undefined,
  locations: ManagedLocation[],
): boolean {
  return isBackupPhoto(photo, locations);
}

export interface LibraryViewProps {
  locations: ManagedLocation[];
  activeLocation: ManagedLocation | null | undefined;
  libraryViewMode: LibraryViewMode;
  onLibraryViewModeChange: (mode: LibraryViewMode) => void;
  kindFilter: KindFilter;
  onKindFilterChange: (filter: KindFilter) => void;
  groupBy: GroupBy;
  onGroupByChange: (groupBy: GroupBy) => void;
  sortMode: SortMode;
  onSortModeChange: (sort: SortMode) => void;
  previewPanelOpen: boolean;
  onTogglePreviewPanel: () => void;
  backupSourceFilter: BackupSourceFilter;
  onBackupSourceFilterChange: (filter: BackupSourceFilter) => void;
  showBackupSourceFilter: boolean;
  personFilter: string | null;
  onClearPersonFilter: () => void;
  tagFilter: string | null;
  onClearTagFilter: () => void;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  similarFilter: {
    anchorId: string;
    anchorName: string;
    matchIds: { id: string; distance: number }[];
  } | null;
  onClearSimilarFilter: () => void;
  selectedIds: Set<string>;
  selectedAllBackup: boolean;
  selectedReadOnly: boolean;
  selectedHasDeletable: boolean;
  onSendToFolder: (ids: string[]) => void;
  onDownloadBackup: (ids: string[]) => void;
  onDeleteSelected: (ids: string[]) => void;
  onClearSelection: () => void;
  visibleTotal: number;
  searchResultCount?: number;
  hasLibraryContent: boolean;
  sections: { title: string; photos: PhotoSummary[] }[];
  sectionBoundaries?: SectionBoundary[];
  getPhotoAt?: (flatIndex: number) => PhotoSummary | undefined;
  libraryLoading: boolean;
  libraryLoadingMore: boolean;
  libraryLoadedCount: number;
  onEnsureRange?: (start: number, end: number) => void | Promise<void>;
  onEvictOutside?: (anchor: number) => void;
  onEnsureLoaded: (flatIndex: number) => void | Promise<void>;
  resetScrollKey?: number;
  selectionAnchorId: string | null;
  similarDistances: Map<string, number> | undefined;
  similarLoading: boolean;
  previewResize: { size: number; onPointerDown: (e: React.PointerEvent) => void };
  previewPhoto: PhotoSummary | undefined;
  previewNavIndex: number;
  previewNavIds: string[];
  lightboxHighlightFaceIds: string[] | undefined;
  onPreviewNavigate: (id: string) => void;
  onOpenFullscreen: (photoId: string) => void;
  onClosePreview: () => void;
  onOpenEditor: (photo: PhotoSummary) => void;
  onShowSimilar: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  onSyncPhotos: () => void;
  onOpenMessageFromPhoto: (link: import('../shared/types').PhoneMessageLink) => void;
  onAnalyzePhotos: (ids: string[]) => void;
  onSendToFolderSingle: (ids: string[]) => void;
  onRepairPhoto: (photoId: string) => void;
  onStraightenPhotos: (photoIds: string[]) => void;
  onFilterByPersonName: (name: string) => void;
  onFilterSceneTag: (tag: string) => void;
  onPhotoSelect: (
    photo: PhotoSummary,
    flatIndex: number,
    modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
  ) => void;
  onOpenLightbox: (id: string) => void;
  onPreview: (photoId: string) => void;
  onPreviewMetadata: (photoId: string) => void;
  onStartSlideshowFromContext?: (scopedIds: string[], startAtId: string) => void;
  addLocation: (path?: string) => void;
  onExportToEditor: (photoId: string) => void;
  leadingSlot?: React.ReactNode;
  compactLayout?: boolean;
  showResizeHandles?: boolean;
  toolbarTitle?: string;
  onOpenPhoneBrowser?: () => void;
}

export default function LibraryView({
  locations,
  activeLocation,
  libraryViewMode,
  onLibraryViewModeChange,
  kindFilter,
  onKindFilterChange,
  groupBy,
  onGroupByChange,
  sortMode,
  onSortModeChange,
  previewPanelOpen,
  onTogglePreviewPanel,
  backupSourceFilter,
  onBackupSourceFilterChange,
  showBackupSourceFilter,
  personFilter,
  onClearPersonFilter,
  tagFilter,
  onClearTagFilter,
  searchQuery,
  onSearchQueryChange,
  similarFilter,
  onClearSimilarFilter,
  selectedIds,
  selectedAllBackup,
  selectedReadOnly,
  selectedHasDeletable,
  onSendToFolder,
  onDownloadBackup,
  onDeleteSelected,
  onClearSelection,
  visibleTotal,
  searchResultCount,
  hasLibraryContent,
  sections,
  sectionBoundaries,
  getPhotoAt,
  libraryLoading,
  libraryLoadingMore,
  libraryLoadedCount,
  onEnsureRange,
  onEvictOutside,
  onEnsureLoaded,
  resetScrollKey,
  selectionAnchorId,
  similarDistances,
  similarLoading,
  previewResize,
  previewPhoto,
  previewNavIndex,
  previewNavIds,
  lightboxHighlightFaceIds,
  onPreviewNavigate,
  onOpenFullscreen,
  onClosePreview,
  onOpenEditor,
  onShowSimilar,
  onSyncPhotos,
  onOpenMessageFromPhoto,
  onAnalyzePhotos,
  onSendToFolderSingle,
  onRepairPhoto,
  onStraightenPhotos,
  onFilterByPersonName,
  onFilterSceneTag,
  onPhotoSelect,
  onOpenLightbox,
  onPreview,
  onPreviewMetadata,
  onStartSlideshowFromContext,
  addLocation,
  onExportToEditor,
  leadingSlot,
  compactLayout = false,
  showResizeHandles = true,
  toolbarTitle,
  onOpenPhoneBrowser,
}: LibraryViewProps) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);

  const isDownloadablePhoto = useCallback(
    (photo: PhotoSummary) => isDownloadableBackupPhoto(photo, locations),
    [locations],
  );
  const isDeletablePhoto = useCallback(
    (photo: PhotoSummary) => !isBackupPhoto(photo, locations),
    [locations],
  );

  const filterChips = useMemo(() => {
    const chips: React.ReactNode[] = [];
    if (personFilter && onClearPersonFilter) {
      chips.push(
        <button key="person" type="button" className="filter-chip" onClick={onClearPersonFilter}>
          Person ×
        </button>,
      );
    }
    if (tagFilter && onClearTagFilter) {
      chips.push(
        <button key="tag" type="button" className="filter-chip" onClick={onClearTagFilter}>
          Tag ×
        </button>,
      );
    }
    if (similarFilter) {
      chips.push(
        <button key="similar" type="button" className="filter-chip" onClick={onClearSimilarFilter}>
          Similar ×
        </button>,
      );
    }
    return chips.length > 0 ? chips : null;
  }, [
    personFilter,
    tagFilter,
    similarFilter,
    onClearPersonFilter,
    onClearTagFilter,
    onClearSimilarFilter,
  ]);

  const toolbarStatusSlot =
    selectedIds.size === 0 ? (
      <span className="count-pill">
        {visibleTotal.toLocaleString()} photo
        {visibleTotal === 1 ? '' : 's'}
      </span>
    ) : null;

  return (
    <div className="library-panel">
      <LibraryToolbar
        title={
          toolbarTitle ??
          (activeLocation ? locationDisplayName(activeLocation) : 'Library')
        }
        leadingSlot={leadingSlot}
        viewMode={libraryViewMode}
        onViewModeChange={onLibraryViewModeChange}
        kindFilter={kindFilter}
        onKindFilterChange={onKindFilterChange}
        groupBy={groupBy}
        onGroupByChange={onGroupByChange}
        sortMode={sortMode}
        onSortModeChange={onSortModeChange}
        previewPanel={compact ? undefined : { open: previewPanelOpen, onToggle: onTogglePreviewPanel }}
        backupSourceFilter={showBackupSourceFilter ? backupSourceFilter : undefined}
        onBackupSourceFilterChange={
          showBackupSourceFilter ? onBackupSourceFilterChange : undefined
        }
        personFilter={personFilter}
        onClearPersonFilter={personFilter ? onClearPersonFilter : undefined}
        tagFilter={tagFilter}
        onClearTagFilter={tagFilter ? onClearTagFilter : undefined}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        searchResultCount={searchResultCount}
        filterChips={filterChips}
        startSlot={toolbarStatusSlot}
        endSlot={
          onOpenPhoneBrowser ? (
            <ToolbarGroup label="Backup views">
              <button type="button" className="button-secondary" onClick={onOpenPhoneBrowser}>
                Phone data
              </button>
            </ToolbarGroup>
          ) : undefined
        }
      />

      {similarFilter ? (
        <div className="library-context-banner similar-filter-banner" role="status">
          <span>
            {similarFilter.matchIds.length === 0
              ? `No similar photos found for ${similarFilter.anchorName}`
              : `Showing ${similarFilter.matchIds.length + 1} visually similar photos`}
          </span>
          <button type="button" className="button-secondary" onClick={onClearSimilarFilter}>
            Show all
          </button>
        </div>
      ) : null}

      {selectedIds.size > 0 ? (
        <SelectionActionBar
          count={selectedIds.size}
          copyOnly={selectedAllBackup}
          onSendToFolder={() => onSendToFolder([...selectedIds])}
          onDownload={selectedReadOnly ? () => onDownloadBackup([...selectedIds]) : undefined}
          onDelete={selectedHasDeletable ? () => onDeleteSelected([...selectedIds]) : undefined}
          onClear={onClearSelection}
        />
      ) : null}

      <div className="library-panel-body">

      {!hasLibraryContent ? (
        <div className="empty-state">
          <h2>No photos yet</h2>
          <p>
            Add a managed location to start building your library.
            <br />
            Photos are indexed in place — nothing is moved or copied.
          </p>
          <button className="button-primary" onClick={() => addLocation()}>
            Add a folder
          </button>
        </div>
      ) : (
        <div className="library-body">
          {libraryLoading && sections.length === 0 ? (
            <div className="library-loading">
              <ViewLoading />
              <div className="skeleton-grid" aria-hidden>
                {Array.from({ length: 12 }, (_, i) => (
                  <div key={i} className="skeleton-cell" />
                ))}
              </div>
            </div>
          ) : visibleTotal === 0 ? (
            <div className="empty-state empty-state-filtered">
              <h2>No matching media</h2>
              <p>Nothing matches the current filters. Try a different media type or location.</p>
            </div>
          ) : (
            <PhotoGrid
              sections={sections}
              sectionBoundaries={sectionBoundaries}
              getPhotoAt={getPhotoAt}
              viewMode={libraryViewMode}
              selectedPhotoId={selectionAnchorId}
              selectedIds={selectedIds}
              similarDistances={similarDistances}
              loadingMore={libraryLoadingMore}
              totalCount={visibleTotal}
              loadedCount={libraryLoadedCount}
              onEnsureRange={similarFilter ? undefined : onEnsureRange}
              onEvictOutside={similarFilter ? undefined : onEvictOutside}
              onEnsureLoaded={similarFilter ? undefined : onEnsureLoaded}
              resetScrollKey={resetScrollKey}
              onPreview={onPreview}
              onEditMetadata={onPreviewMetadata}
              onOpen={onOpenLightbox}
              onSelect={onPhotoSelect}
              onEdit={onOpenEditor}
              onShowSimilar={onShowSimilar}
              onSendToFolder={onSendToFolderSingle}
              onAiAnalyze={onAnalyzePhotos}
              onRepair={onRepairPhoto}
              onStraighten={onStraightenPhotos}
              onDeleteSelected={onDeleteSelected}
              onSlideshow={onStartSlideshowFromContext}
              onViewInMessages={onOpenMessageFromPhoto}
              onDownloadBackup={onDownloadBackup}
              isDownloadablePhoto={isDownloadablePhoto}
              isDeletablePhoto={isDeletablePhoto}
            />
          )}
          {previewPanelOpen && !compactLayout && (
            <div className="preview-pane-wrap" style={{ width: previewResize.size }}>
              {showResizeHandles && (
                <ResizeHandle
                  axis="horizontal"
                  edge="start"
                  label="Resize preview panel"
                  onPointerDown={previewResize.onPointerDown}
                />
              )}
              {previewPhoto ? (
                <PreviewPane
                  photo={previewPhoto}
                  index={previewNavIndex}
                  total={previewNavIds.length}
                  photoIds={previewNavIds}
                  similarLoading={similarLoading}
                  similarDistance={similarDistances?.get(previewPhoto.id)}
                  highlightFaceIds={lightboxHighlightFaceIds}
                  handlers={{
                    onNavigate: onPreviewNavigate,
                    onOpenFullscreen: () => onOpenFullscreen(previewPhoto.id),
                    onClose: onClosePreview,
                    onEdit: onOpenEditor,
                    onShowSimilar: onShowSimilar,
                    onMetadataSaved: onSyncPhotos,
                    onFacesChanged: onSyncPhotos,
                    onViewInMessages: onOpenMessageFromPhoto,
                    onRescanLocation: (id) => void api.rescanLocation(id),
                    onDownload: onDownloadBackup,
                    onAiAnalyze: (id) => onAnalyzePhotos([id]),
                    onSendToFolder: onSendToFolderSingle,
                    onDelete: onDeleteSelected,
                    onRepair: onRepairPhoto,
                    onStraighten: onStraightenPhotos,
                    onFilterPersonByName: onFilterByPersonName,
                    onFilterSceneTag: onFilterSceneTag,
                    onExport: onExportToEditor,
                  }}
                />
              ) : (
                <aside className="preview-pane preview-pane-empty">
                  <div className="preview-header">
                    <span className="preview-filename">Preview</span>
                    <button className="icon-button" title="Close preview" onClick={onClosePreview}>
                      ✕
                    </button>
                  </div>
                  <p className="preview-empty-message">Select a photo to preview</p>
                </aside>
              )}
            </div>
          )}
          {compactLayout && previewPanelOpen && previewPhoto && (
            <PreviewSheet
              photo={previewPhoto}
              index={previewNavIndex}
              total={previewNavIds.length}
              photoIds={previewNavIds}
              similarLoading={similarLoading}
              similarDistance={similarDistances?.get(previewPhoto.id)}
              highlightFaceIds={lightboxHighlightFaceIds}
              handlers={{
                onNavigate: onPreviewNavigate,
                onOpenFullscreen: () => onOpenFullscreen(previewPhoto.id),
                onClose: onClosePreview,
                onEdit: onOpenEditor,
                onShowSimilar: onShowSimilar,
                onMetadataSaved: onSyncPhotos,
                onFacesChanged: onSyncPhotos,
                onViewInMessages: onOpenMessageFromPhoto,
                onRescanLocation: (id) => void api.rescanLocation(id),
                onDownload: onDownloadBackup,
                onAiAnalyze: (id) => onAnalyzePhotos([id]),
                onSendToFolder: onSendToFolderSingle,
                onDelete: onDeleteSelected,
                onRepair: onRepairPhoto,
                onStraighten: onStraightenPhotos,
                onFilterPersonByName: onFilterByPersonName,
                onFilterSceneTag: onFilterSceneTag,
                onExport: onExportToEditor,
              }}
            />
          )}
        </div>
      )}
      </div>
    </div>
  );
}
