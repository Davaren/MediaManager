import type { ReactNode } from 'react';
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
import ViewModeSelector from './ViewModeSelector';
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
  editedOnly?: boolean;
  onEditedOnlyChange?: (value: boolean) => void;
  endSlot?: ReactNode;
  'aria-label'?: string;
}

export default function LibraryToolbar({
  title,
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
  editedOnly,
  onEditedOnlyChange,
  endSlot,
  'aria-label': ariaLabel = 'Library controls',
}: LibraryToolbarProps) {
  const showContentFilters =
    onKindFilterChange ||
    onBackupSourceFilterChange ||
    onEditedOnlyChange ||
    (personFilter && onClearPersonFilter) ||
    (tagFilter && onClearTagFilter);

  return (
    <Toolbar aria-label={ariaLabel}>
      <ToolbarStart>
        {title && <h1>{title}</h1>}
        {startSlot}
      </ToolbarStart>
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
          {previewPanel && (
            <ToolbarToggleButton
              pressed={previewPanel.open}
              title={previewPanel.open ? 'Hide preview panel' : 'Show preview panel'}
              aria-label={previewPanel.open ? 'Hide preview panel' : 'Show preview panel'}
              className="preview-panel-toggle"
              onClick={previewPanel.onToggle}
            >
              ◧ Preview
            </ToolbarToggleButton>
          )}
        </ToolbarGroup>

        {showContentFilters && (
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
                  aria-label="Filter by location"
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
                    onChange={(e) => onEditedOnlyChange(e.target.checked)}
                  />
                  Edited only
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
        )}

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
  );
}
