import { useRef, useState, type ReactNode } from 'react';
import { buildLocationTree, locationFilterLabel } from '../locations';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  ManagedLocation,
  SortMode,
} from '../shared/types';
import {
  BACKUP_SOURCE_OPTIONS,
  GROUP_BY_OPTIONS,
  KIND_FILTER_OPTIONS,
  SORT_OPTIONS,
} from '../shared/libraryFilters';
import type { LibraryViewMode } from '../shared/viewMode';
import { useViewport } from '../hooks/useViewport';
import { isCompactLayout } from '../platform';
import ViewModeSelector from './ViewModeSelector';
import PlaceFilterControl from './PlaceFilterControl';
import LibraryFilterSheet from './LibraryFilterSheet';
import {
  Toolbar,
  ToolbarGroup,
  ToolbarGroups,
  ToolbarSelect,
  ToolbarSeparator,
  ToolbarStart,
  ToolbarToggleButton,
} from './ui/Toolbar';

interface LibraryToolbarProps {
  title?: string;
  leadingSlot?: ReactNode;
  /** Count pill, hints, or other status shown beside the title. */
  startSlot?: ReactNode;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  sortMode: SortMode;
  onSortModeChange: (sort: SortMode) => void;
  kindFilter?: KindFilter;
  onKindFilterChange?: (kind: KindFilter) => void;
  groupBy?: GroupBy;
  onGroupByChange?: (groupBy: GroupBy) => void;
  previewPanel?: { open: boolean; onToggle: () => void };
  locationFilter?: string;
  onLocationFilterChange?: (id: string) => void;
  locations?: ManagedLocation[];
  backupSourceFilter?: BackupSourceFilter;
  onBackupSourceFilterChange?: (filter: BackupSourceFilter) => void;
  personFilter?: string | null;
  onClearPersonFilter?: () => void;
  tagFilter?: string | null;
  onClearTagFilter?: () => void;
  searchQuery?: string;
  onSearchQueryChange?: (value: string) => void;
  onOpenSearchHub?: () => void;
  searchSummary?: string;
  searchResultCount?: number;
  editedOnly?: boolean;
  onEditedOnlyChange?: (value: boolean) => void;
  hideNsfw?: boolean;
  onHideNsfwChange?: (value: boolean) => void;
  showMapView?: boolean;
  onShowMapViewChange?: (value: boolean) => void;
  placeIds?: string[];
  onPlaceIdsChange?: (ids: string[]) => void;
  placeSearch?: string;
  onPlaceSearchChange?: (search: string | undefined) => void;
  hasGeoFilter?: boolean;
  onHasGeoFilterChange?: (value: boolean | undefined) => void;
  endSlot?: ReactNode;
  /** Active filter chips shown below the toolbar */
  filterChips?: ReactNode;
  'aria-label'?: string;
}

function SearchIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </svg>
  );
}

function FilterIcon() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="18"
      height="18"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden
    >
      <path d="M4 6h16M7 12h10M10 18h4" />
    </svg>
  );
}

function renderFilterControls({
  showContentFilters,
  kindFilter,
  onKindFilterChange,
  locationFilter,
  onLocationFilterChange,
  locations,
  backupSourceFilter,
  onBackupSourceFilterChange,
  editedOnly,
  onEditedOnlyChange,
  hideNsfw,
  onHideNsfwChange,
  personFilter,
  onClearPersonFilter,
  tagFilter,
  onClearTagFilter,
}: {
  showContentFilters: boolean;
  kindFilter?: KindFilter;
  onKindFilterChange?: (kind: KindFilter) => void;
  locationFilter?: string;
  onLocationFilterChange?: (id: string) => void;
  locations?: ManagedLocation[];
  backupSourceFilter?: BackupSourceFilter;
  onBackupSourceFilterChange?: (filter: BackupSourceFilter) => void;
  editedOnly?: boolean;
  onEditedOnlyChange?: (value: boolean) => void;
  hideNsfw?: boolean;
  onHideNsfwChange?: (value: boolean) => void;
  personFilter?: string | null;
  onClearPersonFilter?: () => void;
  tagFilter?: string | null;
  onClearTagFilter?: () => void;
}) {
  if (!showContentFilters) return null;

  return (
    <>
      <ToolbarSeparator />
      <ToolbarGroup label="Filters">
        {onKindFilterChange && kindFilter !== undefined && (
          <ToolbarSelect
            value={kindFilter}
            aria-label="Filter by media type"
            onChange={onKindFilterChange}
          >
            {KIND_FILTER_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </ToolbarSelect>
        )}
        {onLocationFilterChange && locationFilter !== undefined && locations && (
          <ToolbarSelect
            value={locationFilter}
            aria-label="Filter by folder"
            onChange={onLocationFilterChange}
          >
            <option value="all">All locations</option>
            {buildLocationTree(locations).flatMap(({ location, children }) => [
              <option key={location.id} value={location.id}>
                {locationFilterLabel(location)}
              </option>,
              ...children.map((child) => (
                <option key={child.id} value={child.id}>
                  {locationFilterLabel(child, 1)}
                </option>
              )),
            ])}
          </ToolbarSelect>
        )}
        {onBackupSourceFilterChange && backupSourceFilter !== undefined && (
          <ToolbarSelect
            value={backupSourceFilter}
            aria-label="Filter backup source"
            onChange={onBackupSourceFilterChange}
          >
            {BACKUP_SOURCE_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </ToolbarSelect>
        )}
        {onEditedOnlyChange && editedOnly !== undefined && (
          <label className="toolbar-check">
            <input
              type="checkbox"
              checked={editedOnly}
              aria-label="Edited only"
              onChange={(e) => onEditedOnlyChange(e.target.checked)}
            />
            Edited only
          </label>
        )}
        {onHideNsfwChange && hideNsfw !== undefined && (
          <label className="toolbar-check">
            <input
              type="checkbox"
              checked={hideNsfw}
              aria-label="Hide NSFW"
              onChange={(e) => onHideNsfwChange(e.target.checked)}
            />
            Hide NSFW
          </label>
        )}
        {personFilter && onClearPersonFilter && (
          <button type="button" className="toolbar-group-btn" onClick={onClearPersonFilter}>
            Clear person
          </button>
        )}
        {tagFilter && onClearTagFilter && (
          <button type="button" className="toolbar-group-btn" onClick={onClearTagFilter}>
            Clear tag
          </button>
        )}
      </ToolbarGroup>
    </>
  );
}

export default function LibraryToolbar({
  title,
  leadingSlot,
  startSlot,
  viewMode,
  onViewModeChange,
  sortMode,
  onSortModeChange,
  kindFilter,
  onKindFilterChange,
  groupBy,
  onGroupByChange,
  previewPanel,
  locationFilter,
  onLocationFilterChange,
  locations,
  backupSourceFilter,
  onBackupSourceFilterChange,
  personFilter,
  onClearPersonFilter,
  tagFilter,
  onClearTagFilter,
  searchQuery,
  onSearchQueryChange,
  onOpenSearchHub,
  searchSummary,
  searchResultCount,
  editedOnly,
  onEditedOnlyChange,
  hideNsfw,
  onHideNsfwChange,
  showMapView,
  onShowMapViewChange,
  placeIds,
  onPlaceIdsChange,
  placeSearch,
  onPlaceSearchChange,
  hasGeoFilter,
  onHasGeoFilterChange,
  endSlot,
  filterChips,
  'aria-label': ariaLabel = 'Library controls',
}: LibraryToolbarProps) {
  const { layout } = useViewport();
  const compact = isCompactLayout(layout);
  const [filterSheetOpen, setFilterSheetOpen] = useState(false);
  const searchInputRef = useRef<HTMLInputElement>(null);

  const showContentFilters =
    onKindFilterChange ||
    onBackupSourceFilterChange ||
    onEditedOnlyChange ||
    onHideNsfwChange ||
    (personFilter && onClearPersonFilter) ||
    (tagFilter && onClearTagFilter);

  const filterProps = {
    viewMode,
    onViewModeChange,
    sortMode,
    onSortModeChange,
    kindFilter,
    onKindFilterChange,
    groupBy,
    onGroupByChange,
    locationFilter,
    onLocationFilterChange,
    locations,
    backupSourceFilter,
    onBackupSourceFilterChange,
    editedOnly,
    onEditedOnlyChange,
  };

  const filterControls = renderFilterControls({
    showContentFilters: !!showContentFilters,
    kindFilter,
    onKindFilterChange,
    locationFilter,
    onLocationFilterChange,
    locations,
    backupSourceFilter,
    onBackupSourceFilterChange,
    editedOnly,
    onEditedOnlyChange,
    hideNsfw,
    onHideNsfwChange,
    personFilter,
    onClearPersonFilter,
    tagFilter,
    onClearTagFilter,
  });

  const hasSearch = (onSearchQueryChange && searchQuery !== undefined) || onOpenSearchHub;
  const showSearchResults = searchResultCount !== undefined && Boolean(searchQuery?.trim() || searchSummary);

  const searchRow = hasSearch ? (
    <div className={`library-toolbar__search${compact ? ' mobile-docked-search' : ''}`}>
      {onOpenSearchHub ? (
        <button
          type="button"
          className="library-toolbar-search-trigger"
          onClick={onOpenSearchHub}
          aria-label="Open search"
        >
          <SearchIcon />
          <span>{searchSummary || searchQuery?.trim() || 'Search media…'}</span>
          {!compact ? <kbd>Ctrl K</kbd> : null}
        </button>
      ) : (
        <label className="library-toolbar-search-field">
          <SearchIcon />
          <input
            ref={searchInputRef}
            type="search"
            className="toolbar-search"
            placeholder="Search media…"
            value={searchQuery}
            aria-label="Search media"
            onChange={(e) => onSearchQueryChange?.(e.target.value)}
          />
          {searchQuery ? (
            <button
              type="button"
              className="library-toolbar-search-clear icon-button"
              aria-label="Clear search"
              onClick={() => {
                onSearchQueryChange?.('');
                searchInputRef.current?.focus();
              }}
            >
              ✕
            </button>
          ) : null}
        </label>
      )}
      {showSearchResults ? (
        <span className="toolbar-search-results" aria-live="polite">
          {searchResultCount!.toLocaleString()} result{searchResultCount === 1 ? '' : 's'}
        </span>
      ) : null}
    </div>
  ) : null;

  const controlsRow = !compact ? (
    <Toolbar aria-label="Library view and filters" className="library-toolbar__controls">
      <ToolbarGroups>
        <ToolbarGroup label="View">
          <ViewModeSelector value={viewMode} onChange={onViewModeChange} nested />
          {onGroupByChange && groupBy !== undefined && (
            <ToolbarSelect value={groupBy} aria-label="Group by" onChange={onGroupByChange}>
              {GROUP_BY_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  {opt.label}
                </option>
              ))}
            </ToolbarSelect>
          )}
          {onShowMapViewChange && (
            <ToolbarToggleButton
              pressed={showMapView === true}
              aria-label="Map view"
              onClick={() => onShowMapViewChange(!showMapView)}
            >
              Map
            </ToolbarToggleButton>
          )}
          {onPlaceIdsChange && onPlaceSearchChange && onHasGeoFilterChange && (
            <PlaceFilterControl
              placeIds={placeIds ?? []}
              placeSearch={placeSearch}
              hasGeo={hasGeoFilter}
              onPlaceIdsChange={onPlaceIdsChange}
              onPlaceSearchChange={onPlaceSearchChange}
              onHasGeoChange={onHasGeoFilterChange}
            />
          )}
          {previewPanel && (
            <ToolbarToggleButton
              pressed={previewPanel.open}
              title={previewPanel.open ? 'Hide preview panel' : 'Show preview panel'}
              aria-label={previewPanel.open ? 'Hide preview panel' : 'Show preview panel'}
              className="preview-panel-toggle"
              onClick={previewPanel.onToggle}
            >
              <svg
                className="preview-panel-icon"
                viewBox="0 0 16 16"
                width="16"
                height="16"
                aria-hidden
                fill="currentColor"
              >
                <path d="M2 2h12v12H2V2zm1 1v10h5V3H3zm6 0v10h4V3H9z" />
              </svg>
            </ToolbarToggleButton>
          )}
        </ToolbarGroup>

        {filterControls}

        <ToolbarSeparator />
        <ToolbarGroup label="Sort">
          <ToolbarSelect value={sortMode} aria-label="Sort order" onChange={onSortModeChange}>
            {SORT_OPTIONS.map((opt) => (
              <option key={opt.value} value={opt.value}>
                {opt.label}
              </option>
            ))}
          </ToolbarSelect>
        </ToolbarGroup>

        {endSlot && (
          <>
            <ToolbarSeparator />
            {endSlot}
          </>
        )}
      </ToolbarGroups>
    </Toolbar>
  ) : null;

  return (
    <div className="library-toolbar" role="region" aria-label={ariaLabel}>
      <Toolbar className="library-toolbar__header">
        <ToolbarStart>
          {leadingSlot}
          {title ? <h1 className="library-toolbar-title">{title}</h1> : null}
          {!compact && startSlot ? (
            <div className="library-toolbar__status">{startSlot}</div>
          ) : null}
        </ToolbarStart>
        <ToolbarGroups>
          {compact && startSlot ? (
            <div className="library-toolbar__status library-toolbar__status--compact">{startSlot}</div>
          ) : null}
          {compact ? (
            <ToolbarGroup label="Filters">
              <button
                type="button"
                className="toolbar-group-btn library-toolbar-filter-btn"
                aria-label="View and filters"
                onClick={() => setFilterSheetOpen(true)}
              >
                <FilterIcon />
                <span className="library-toolbar-filter-label">Filters</span>
              </button>
            </ToolbarGroup>
          ) : null}
          {compact && endSlot ? endSlot : null}
        </ToolbarGroups>
      </Toolbar>

      {searchRow}
      {controlsRow}

      {filterChips ? <div className="library-toolbar-chips">{filterChips}</div> : null}

      {compact ? (
        <LibraryFilterSheet
          open={filterSheetOpen}
          onClose={() => setFilterSheetOpen(false)}
          {...filterProps}
        />
      ) : null}
    </div>
  );
}
