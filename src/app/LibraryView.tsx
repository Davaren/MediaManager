import { lazy, Suspense, useCallback, useMemo, memo } from 'react';
import PhotoGrid from '../components/PhotoGrid';
import WindowedMediaGrid from '../components/WindowedMediaGrid';
import type { UseLibraryGridResult } from '../libraryGrid/useLibraryGrid';
import PreviewPane from '../components/PreviewPane';
import PreviewSheet from '../components/PreviewSheet';
import SelectionActionBar from '../components/SelectionActionBar';
import LibraryToolbar from '../components/LibraryToolbar';
import ResizeHandle from '../components/ResizeHandle';
import ViewLoading from '../components/ViewLoading';
import { ToolbarGroup } from '../components/ui/Toolbar';
import { useViewport } from '../hooks/useViewport';
import { isCompactLayout, supportsImageStraighten } from '../platform';
import { api } from '../api';
import { isBackupPhoto } from '../backupPhotos';
import { isRepairablePhoto } from '../shared/imageRepair';
import type { PreviewContextMenuScope } from '../shared/contextMenuScope';
import { locationDisplayName } from '../format';
import { kindAwareMediaLabel, searchQuerySummary } from '../shared/librarySearch';
import type { LibrarySearchState } from '../shared/librarySearch';
import type { PhotosQueryOptions } from '../shared/types';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  ManagedLocation,
  PersonWithStats,
  PhotoSummary,
  SectionBoundary,
  SortMode,
} from '../shared/types';
import type { LibraryViewMode } from '../shared/viewMode';

const GeoMapView = lazy(() => import('../components/GeoMapView'));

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
  showMapView?: boolean;
  onShowMapViewChange?: (value: boolean) => void;
  placeIds?: string[];
  onPlaceIdsChange?: (ids: string[]) => void;
  placeSearch?: string;
  onPlaceSearchChange?: (search: string | undefined) => void;
  hasGeoFilter?: boolean;
  onHasGeoFilterChange?: (value: boolean | undefined) => void;
  libraryQueryOptions?: PhotosQueryOptions;
  geoBounds?: import('../shared/types').GeoBounds;
  onSetGeoBounds?: (bounds: import('../shared/types').GeoBounds) => void;
  onClearGeoBounds?: () => void;
  personFilters: string[];
  personFilterLabels: { id: string; name: string }[];
  personMatch: import('../shared/types').PersonMatchMode;
  onPersonMatchChange: (mode: import('../shared/types').PersonMatchMode) => void;
  onRemovePersonFilter: (id: string) => void;
  onClearPersonFilters: () => void;
  tagFilters: string[];
  onRemoveTagFilter: (tag: string) => void;
  onClearTagFilters: () => void;
  hasFacesFilter: boolean;
  onClearHasFacesFilter: () => void;
  hideNsfwFilter: boolean;
  onHideNsfwFilterChange: (value: boolean) => void;
  onClearHideNsfwFilter: () => void;
  nsfwOnlyFilter?: boolean;
  onClearNsfwOnlyFilter?: () => void;
  dateFromMs?: number;
  dateToMs?: number;
  onClearDateFilter?: () => void;
  onExportAll?: () => void;
  personFilter: string | null;
  onClearPersonFilter: () => void;
  tagFilter: string | null;
  onClearTagFilter: () => void;
  searchQuery: string;
  onSearchQueryChange: (value: string) => void;
  onOpenSearchHub?: () => void;
  librarySearchState?: LibrarySearchState;
  onClearAllFilters?: () => void;
  onClearResultLimit?: () => void;
  catalogHasContent: boolean;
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
  onExportSelected?: () => void;
  onEmbedMetadata?: () => void;
  onDeleteSelected: (ids: string[]) => void;
  onClearSelection: () => void;
  visibleTotal: number;
  searchResultCount?: number;
  libraryGrid: UseLibraryGridResult;
  libraryQueryEnabled: boolean;
  sections: { title: string; photos: PhotoSummary[] }[];
  selectionAnchorId: string | null;
  similarDistances: Map<string, number> | undefined;
  similarLoading: boolean;
  previewResize: { size: number; onPointerDown: (e: React.PointerEvent) => void };
  previewPhoto: PhotoSummary | undefined;
  previewNavIndex: number;
  previewNavIds: string[];
  previewNavTotal?: number;
  lightboxHighlightFaceIds: string[] | undefined;
  onPreviewNavigate: (id: string) => void;
  onOpenFullscreen: (photoId: string) => void;
  onClosePreview: () => void;
  onOpenEditor: (photo: PhotoSummary) => void;
  onShowSimilar: (photo: PhotoSummary, opts?: { keepViewer?: boolean }) => void;
  onOpenMessageFromPhoto: (link: import('../shared/types').PhoneMessageLink) => void;
  onAnalyzePhotos: (ids: string[]) => void;
  onSendToFolderSingle: (ids: string[]) => void;
  onRepairPhoto: (photoId: string) => void;
  onStraightenPhotos: (photoIds: string[]) => void;
  onRestoreStraightenPhoto: (photoId: string) => void;
  onFilterByPersonName: (name: string) => void;
  onFilterSceneTag: (tag: string) => void;
  onPhotoSelect: (
    photo: PhotoSummary,
    flatIndex: number,
    modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
  ) => void;
  onOpenLightbox: (id: string) => void;
  onPreview: (photoId: string, flatIndex?: number) => void;
  onPreviewMetadata: (photoId: string, flatIndex?: number) => void;
  onStartSlideshowFromContext?: (scopedIds: string[], startAtId: string) => void;
  addLocation: (path?: string) => void;
  onExportToEditor: (photoId: string) => void;
  embedMetadataOnSave?: boolean;
  leadingSlot?: React.ReactNode;
  compactLayout?: boolean;
  showResizeHandles?: boolean;
  toolbarTitle?: string;
  onOpenPhoneBrowser?: () => void;
  onUnlockBackup?: () => void;
  pendingGridRefresh?: { reason: string } | null;
  onApplyPendingGridRefresh?: () => void;
  onDismissPendingGridRefresh?: () => void;
}

function LibraryView({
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
  showMapView,
  onShowMapViewChange,
  placeIds,
  onPlaceIdsChange,
  placeSearch,
  onPlaceSearchChange,
  hasGeoFilter,
  onHasGeoFilterChange,
  libraryQueryOptions,
  geoBounds,
  onSetGeoBounds,
  onClearGeoBounds,
  personFilters,
  personFilterLabels,
  personMatch,
  onPersonMatchChange,
  onRemovePersonFilter,
  onClearPersonFilters,
  personFilter,
  onClearPersonFilter,
  tagFilters,
  onRemoveTagFilter,
  onClearTagFilters,
  tagFilter,
  onClearTagFilter,
  hasFacesFilter,
  onClearHasFacesFilter,
  hideNsfwFilter,
  onHideNsfwFilterChange,
  onClearHideNsfwFilter,
  nsfwOnlyFilter,
  onClearNsfwOnlyFilter,
  dateFromMs,
  dateToMs,
  onClearDateFilter,
  onExportAll,
  searchQuery,
  onSearchQueryChange,
  onOpenSearchHub,
  librarySearchState,
  onClearAllFilters,
  onClearResultLimit,
  similarFilter,
  onClearSimilarFilter,
  selectedIds,
  selectedAllBackup,
  selectedReadOnly,
  selectedHasDeletable,
  onSendToFolder,
  onDownloadBackup,
  onExportSelected,
  onEmbedMetadata,
  onDeleteSelected,
  onClearSelection,
  visibleTotal,
  searchResultCount,
  catalogHasContent,
  libraryGrid,
  libraryQueryEnabled,
  sections,
  selectionAnchorId,
  similarDistances,
  similarLoading,
  previewResize,
  previewPhoto,
  previewNavIndex,
  previewNavIds,
  previewNavTotal,
  lightboxHighlightFaceIds,
  onPreviewNavigate,
  onOpenFullscreen,
  onClosePreview,
  onOpenEditor,
  onShowSimilar,
  onOpenMessageFromPhoto,
  onAnalyzePhotos,
  onSendToFolderSingle,
  onRepairPhoto,
  onStraightenPhotos,
  onRestoreStraightenPhoto,
  onFilterByPersonName,
  onFilterSceneTag,
  onPhotoSelect,
  onOpenLightbox,
  onPreview,
  onPreviewMetadata,
  onStartSlideshowFromContext,
  addLocation,
  onExportToEditor,
  embedMetadataOnSave,
  leadingSlot,
  compactLayout = false,
  showResizeHandles = true,
  toolbarTitle,
  onOpenPhoneBrowser,
  onUnlockBackup,
  pendingGridRefresh,
  onApplyPendingGridRefresh,
  onDismissPendingGridRefresh,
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

  const getPhotoForContextMenu = useCallback(
    (id: string) => {
      if (previewPhoto?.id === id) return previewPhoto;
      for (const section of sections) {
        const match = section.photos.find((p) => p.id === id);
        if (match) return match;
      }
      for (let i = 0; i < libraryGrid.total; i++) {
        const photo = libraryGrid.getPhotoAt(i);
        if (photo?.id === id) return photo;
      }
      return undefined;
    },
    [previewPhoto, sections, libraryGrid.getPhotoAt, libraryGrid.total],
  );

  const previewContextMenuScope = useMemo(
    (): PreviewContextMenuScope => ({
      selectedIds,
      getPhoto: getPhotoForContextMenu,
      onSlideshow: onStartSlideshowFromContext,
      onAiAnalyzeSelection: onAnalyzePhotos,
      isDownloadablePhoto,
      isDeletablePhoto,
    }),
    [
      selectedIds,
      getPhotoForContextMenu,
      onStartSlideshowFromContext,
      onAnalyzePhotos,
      isDownloadablePhoto,
      isDeletablePhoto,
    ],
  );

  const singleStraightenSelection = useMemo(() => {
    if (selectedIds.size !== 1 || !supportsImageStraighten()) return undefined;
    const id = [...selectedIds][0]!;
    const photo =
      previewPhoto?.id === id
        ? previewPhoto
        : sections.flatMap((section) => section.photos).find((p) => p.id === id);
    if (!photo || !isRepairablePhoto(photo)) return undefined;
    return id;
  }, [selectedIds, previewPhoto, sections]);

  const peopleForChipLabels = useMemo(
    (): PersonWithStats[] =>
      personFilterLabels.map(({ id, name }) => ({
        id,
        name,
        photoCount: 0,
        faceCount: 0,
        createdAt: 0,
      })),
    [personFilterLabels],
  );

  const filterChips = useMemo(() => {
    const chips: React.ReactNode[] = [];
    if (librarySearchState) {
      for (const chip of searchQuerySummary(librarySearchState, peopleForChipLabels)) {
        chips.push(
          <button
            key={chip.key}
            type="button"
            className="filter-chip"
            onClick={() => {
              if (chip.clear === 'search') onSearchQueryChange('');
              else if (chip.clear === 'personIds') onClearPersonFilters();
              else if (chip.clear === 'tags') onClearTagFilters();
              else if (chip.clear === 'hasFaces') onClearHasFacesFilter();
              else if (chip.clear === 'hideNsfw') onClearHideNsfwFilter();
              else if (chip.clear === 'nsfwOnly') onClearNsfwOnlyFilter?.();
              else if (chip.clear === 'date') onClearDateFilter?.();
              else if (chip.clear === 'kind') onKindFilterChange('all');
              else if (chip.clear === 'backupSource') onBackupSourceFilterChange('all');
              else if (chip.clear === 'resultLimit') onClearResultLimit?.();
            }}
          >
            {chip.label} ×
          </button>,
        );
      }
    }
    if (personFilters.length > 1) {
      chips.push(
        <button
          key="person-match"
          type="button"
          className="filter-chip filter-chip--toggle"
          onClick={() => onPersonMatchChange(personMatch === 'all' ? 'any' : 'all')}
        >
          {personMatch === 'all' ? 'All people' : 'Any people'}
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
    if (chips.length > 0 && onClearAllFilters) {
      chips.push(
        <button key="clear-all" type="button" className="filter-chip filter-chip--clear" onClick={onClearAllFilters}>
          Clear all
        </button>,
      );
    }
    return chips.length > 0 ? chips : null;
  }, [
    librarySearchState,
    peopleForChipLabels,
    onSearchQueryChange,
    onClearPersonFilters,
    onClearTagFilters,
    onClearHasFacesFilter,
    onClearHideNsfwFilter,
    onClearNsfwOnlyFilter,
    onClearDateFilter,
    onKindFilterChange,
    onBackupSourceFilterChange,
    onClearAllFilters,
    onClearResultLimit,
    personFilters.length,
    personMatch,
    onPersonMatchChange,
    similarFilter,
    onClearSimilarFilter,
  ]);

  const toolbarStatusSlot =
    selectedIds.size === 0 ? (
      <span className="count-pill">
        {kindAwareMediaLabel(kindFilter === 'all' ? undefined : kindFilter, visibleTotal)}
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
        hideNsfw={hideNsfwFilter}
        onHideNsfwChange={onHideNsfwFilterChange}
        showMapView={showMapView}
        onShowMapViewChange={onShowMapViewChange}
        placeIds={placeIds}
        onPlaceIdsChange={onPlaceIdsChange}
        placeSearch={placeSearch}
        onPlaceSearchChange={onPlaceSearchChange}
        hasGeoFilter={hasGeoFilter}
        onHasGeoFilterChange={onHasGeoFilterChange}
        searchQuery={searchQuery}
        onSearchQueryChange={onSearchQueryChange}
        onOpenSearchHub={onOpenSearchHub}
        searchSummary={librarySearchState?.search}
        searchResultCount={searchResultCount}
        filterChips={filterChips}
        startSlot={toolbarStatusSlot}
        endSlot={
          <>
            {onExportAll ? (
              <ToolbarGroup label="Export">
                <button type="button" className="button-secondary" onClick={onExportAll}>
                  Export all ({visibleTotal.toLocaleString()})
                </button>
              </ToolbarGroup>
            ) : null}
            {onOpenPhoneBrowser ? (
              <ToolbarGroup label="Backup views">
                <button type="button" className="button-secondary" onClick={onOpenPhoneBrowser}>
                  Phone data
                </button>
              </ToolbarGroup>
            ) : null}
          </>
        }
      />

      {activeLocation?.backupMeta?.locked && onUnlockBackup ? (
        <div className="library-context-banner" role="status">
          <span>
            {locationDisplayName(activeLocation)} is encrypted. Enter your backup password to scan
            photos and browse phone data.
          </span>
          <button type="button" className="button-primary" onClick={onUnlockBackup}>
            Unlock backup…
          </button>
        </div>
      ) : null}

      {pendingGridRefresh ? (
        <div className="library-context-banner" role="status">
          <span>{pendingGridRefresh.reason}</span>
          {onApplyPendingGridRefresh ? (
            <button type="button" className="button-primary" onClick={onApplyPendingGridRefresh}>
              Refresh now
            </button>
          ) : null}
          {onDismissPendingGridRefresh ? (
            <button type="button" className="button-secondary" onClick={onDismissPendingGridRefresh}>
              Dismiss
            </button>
          ) : null}
        </div>
      ) : null}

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

      <div className="library-panel-body">
        <div className="library-selection-bar-slot">
          {selectedIds.size > 0 ? (
            <SelectionActionBar
              count={selectedIds.size}
              copyOnly={selectedAllBackup}
              onSendToFolder={() => onSendToFolder([...selectedIds])}
              onDownload={selectedReadOnly ? () => onDownloadBackup([...selectedIds]) : undefined}
              onExport={onExportSelected}
              onEmbedMetadata={!selectedAllBackup ? onEmbedMetadata : undefined}
              onStraighten={
                singleStraightenSelection
                  ? () => onStraightenPhotos([singleStraightenSelection])
                  : undefined
              }
              onDelete={selectedHasDeletable ? () => onDeleteSelected([...selectedIds]) : undefined}
              onClear={onClearSelection}
            />
          ) : null}
        </div>

      {!catalogHasContent && libraryGrid.loading ? (
        <div className="library-loading">
          <ViewLoading />
          <div className="skeleton-grid" aria-hidden>
            {Array.from({ length: 12 }, (_, i) => (
              <div key={i} className="skeleton-cell" />
            ))}
          </div>
        </div>
      ) : !catalogHasContent ? (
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
          {showMapView && libraryQueryOptions ? (
            <Suspense fallback={<ViewLoading />}>
              <GeoMapView
                queryOptions={libraryQueryOptions}
                activeBounds={geoBounds}
                onSelectPhoto={(id) => onOpenLightbox(id)}
                onApplyGeoBounds={onSetGeoBounds}
                onClearGeoBounds={onClearGeoBounds}
              />
            </Suspense>
          ) : similarFilter ? (
            libraryGrid.loading && sections.length === 0 ? (
              <div className="library-loading">
                <ViewLoading />
                <div className="skeleton-grid" aria-hidden>
                  {Array.from({ length: 12 }, (_, i) => (
                    <div key={i} className="skeleton-cell" />
                  ))}
                </div>
              </div>
            ) : (
              <PhotoGrid
                sections={sections}
                viewMode={libraryViewMode}
                selectedPhotoId={selectionAnchorId}
                selectedIds={selectedIds}
                similarDistances={similarDistances}
                totalCount={visibleTotal}
                loadedCount={sections.reduce((n, s) => n + s.photos.length, 0)}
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
                onRestoreStraighten={onRestoreStraightenPhoto}
                onDeleteSelected={onDeleteSelected}
                onSlideshow={onStartSlideshowFromContext}
                onViewInMessages={onOpenMessageFromPhoto}
                onDownloadBackup={onDownloadBackup}
                isDownloadablePhoto={isDownloadablePhoto}
                isDeletablePhoto={isDeletablePhoto}
                lazyFetchEnabled={false}
              />
            )
          ) : (
            <WindowedMediaGrid
              queryOptions={libraryQueryOptions ?? {}}
              enabled={libraryQueryEnabled}
              store={libraryGrid}
              viewMode={libraryViewMode}
              selectedPhotoId={selectionAnchorId}
              selectedIds={selectedIds}
              similarDistances={similarDistances}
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
              onRestoreStraighten={onRestoreStraightenPhoto}
              onDeleteSelected={onDeleteSelected}
              onSlideshow={onStartSlideshowFromContext}
              onViewInMessages={onOpenMessageFromPhoto}
              onDownloadBackup={onDownloadBackup}
              isDownloadablePhoto={isDownloadablePhoto}
              isDeletablePhoto={isDeletablePhoto}
              renderEmpty={() => (
                <div className="empty-state empty-state-filtered">
                  <h2>No matching media</h2>
                  <p>Nothing matches the current filters. Try different keywords or clear filters.</p>
                  {onClearAllFilters ? (
                    <button type="button" className="button-secondary" onClick={onClearAllFilters}>
                      Clear all filters
                    </button>
                  ) : null}
                </div>
              )}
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
                  total={previewNavTotal ?? previewNavIds.length}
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
                    onFacesChanged: undefined,
                    onViewInMessages: onOpenMessageFromPhoto,
                    onRescanLocation: (id) => void api.rescanLocation(id),
                    onDownload: onDownloadBackup,
                    onAiAnalyze: (id) => onAnalyzePhotos([id]),
                    onSendToFolder: onSendToFolderSingle,
                    onDelete: onDeleteSelected,
                    onRepair: onRepairPhoto,
                    onStraighten: onStraightenPhotos,
                    onRestoreStraighten: onRestoreStraightenPhoto,
                    onFilterPersonByName: onFilterByPersonName,
                    onFilterSceneTag: onFilterSceneTag,
                    onExport: onExportToEditor,
                  }}
                  contextMenuScope={previewContextMenuScope}
                  embedMetadataOnSave={embedMetadataOnSave}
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
              total={previewNavTotal ?? previewNavIds.length}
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
                onFacesChanged: undefined,
                onViewInMessages: onOpenMessageFromPhoto,
                onRescanLocation: (id) => void api.rescanLocation(id),
                onDownload: onDownloadBackup,
                onAiAnalyze: (id) => onAnalyzePhotos([id]),
                onSendToFolder: onSendToFolderSingle,
                onDelete: onDeleteSelected,
                onRepair: onRepairPhoto,
                onStraighten: onStraightenPhotos,
                onRestoreStraighten: onRestoreStraightenPhoto,
                onFilterPersonByName: onFilterByPersonName,
                onFilterSceneTag: onFilterSceneTag,
                onExport: onExportToEditor,
              }}
              contextMenuScope={previewContextMenuScope}
            />
          )}
        </div>
      )}
      </div>
    </div>
  );
}

export default memo(LibraryView);
