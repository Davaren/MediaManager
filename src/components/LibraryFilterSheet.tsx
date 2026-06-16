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
import { VIEW_MODE_OPTIONS } from '../shared/viewMode';
import ActionSheet, { ActionSheetButton } from './ui/ActionSheet';
import { MenuItem } from './ui/Menu';

export interface LibraryFilterSheetProps {
  open: boolean;
  onClose: () => void;
  viewMode: LibraryViewMode;
  onViewModeChange: (mode: LibraryViewMode) => void;
  sortMode: SortMode;
  onSortModeChange: (sort: SortMode) => void;
  kindFilter?: KindFilter;
  onKindFilterChange?: (kind: KindFilter) => void;
  groupBy?: GroupBy;
  onGroupByChange?: (groupBy: GroupBy) => void;
  locationFilter?: string;
  onLocationFilterChange?: (id: string) => void;
  locations?: ManagedLocation[];
  backupSourceFilter?: BackupSourceFilter;
  onBackupSourceFilterChange?: (filter: BackupSourceFilter) => void;
  editedOnly?: boolean;
  onEditedOnlyChange?: (value: boolean) => void;
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="library-filter-section">
      <h3 className="library-filter-section-title">{title}</h3>
      <div className="library-filter-options">{children}</div>
    </div>
  );
}

export default function LibraryFilterSheet({
  open,
  onClose,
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
}: LibraryFilterSheetProps) {
  return (
    <ActionSheet open={open} onClose={onClose} title="View and filters">
      <Section title="View layout">
        {VIEW_MODE_OPTIONS.map((opt) => (
          <ActionSheetButton
            key={opt.id}
            onClick={() => {
              onViewModeChange(opt.id);
            }}
          >
            {opt.label}
            {viewMode === opt.id ? ' ✓' : ''}
          </ActionSheetButton>
        ))}
      </Section>

      <Section title="Sort">
        {SORT_OPTIONS.map((opt) => (
          <ActionSheetButton
            key={opt.value}
            onClick={() => onSortModeChange(opt.value)}
          >
            {opt.label}
            {sortMode === opt.value ? ' ✓' : ''}
          </ActionSheetButton>
        ))}
      </Section>

      {onGroupByChange && groupBy !== undefined && (
        <Section title="Group by">
          {GROUP_BY_OPTIONS.map((opt) => (
            <ActionSheetButton key={opt.value} onClick={() => onGroupByChange(opt.value)}>
              {opt.label}
              {groupBy === opt.value ? ' ✓' : ''}
            </ActionSheetButton>
          ))}
        </Section>
      )}

      {onKindFilterChange && kindFilter !== undefined && (
        <Section title="Media type">
          {KIND_FILTER_OPTIONS.map((opt) => (
            <ActionSheetButton key={opt.value} onClick={() => onKindFilterChange(opt.value)}>
              {opt.label}
              {kindFilter === opt.value ? ' ✓' : ''}
            </ActionSheetButton>
          ))}
        </Section>
      )}

      {onLocationFilterChange && locationFilter !== undefined && locations && (
        <Section title="Location">
          <ActionSheetButton onClick={() => onLocationFilterChange('all')}>
            All locations{locationFilter === 'all' ? ' ✓' : ''}
          </ActionSheetButton>
          {buildLocationTree(locations).flatMap(({ location, children }) => [
            <ActionSheetButton key={location.id} onClick={() => onLocationFilterChange(location.id)}>
              {locationFilterLabel(location)}
              {locationFilter === location.id ? ' ✓' : ''}
            </ActionSheetButton>,
            ...children.map((child) => (
              <ActionSheetButton key={child.id} onClick={() => onLocationFilterChange(child.id)}>
                {locationFilterLabel(child, 1)}
                {locationFilter === child.id ? ' ✓' : ''}
              </ActionSheetButton>
            )),
          ])}
        </Section>
      )}

      {onBackupSourceFilterChange && backupSourceFilter !== undefined && (
        <Section title="Backup source">
          {BACKUP_SOURCE_OPTIONS.map((opt) => (
            <ActionSheetButton
              key={opt.value}
              onClick={() => onBackupSourceFilterChange(opt.value)}
            >
              {opt.label}
              {backupSourceFilter === opt.value ? ' ✓' : ''}
            </ActionSheetButton>
          ))}
        </Section>
      )}

      {onEditedOnlyChange && editedOnly !== undefined && (
        <Section title="Edited">
          <ActionSheetButton onClick={() => onEditedOnlyChange(!editedOnly)}>
            {editedOnly ? 'Show all photos ✓' : 'Edited only'}
          </ActionSheetButton>
        </Section>
      )}
    </ActionSheet>
  );
}

/** Inline filter menu content for ToolbarOverflowButton on compact (non-narrow). */
export function LibraryFilterMenuContent(props: Omit<LibraryFilterSheetProps, 'open' | 'onClose'>) {
  const {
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
  } = props;

  return (
    <>
      <div className="toolbar-more-label">View</div>
      {VIEW_MODE_OPTIONS.map((opt) => (
        <MenuItem
          key={opt.id}
          role="menuitemradio"
          checked={viewMode === opt.id}
          onSelect={() => onViewModeChange(opt.id)}
        >
          {opt.label}
        </MenuItem>
      ))}
      <div className="toolbar-more-label">Sort</div>
      {SORT_OPTIONS.map((opt) => (
        <MenuItem
          key={opt.value}
          role="menuitemradio"
          checked={sortMode === opt.value}
          onSelect={() => onSortModeChange(opt.value)}
        >
          {opt.label}
        </MenuItem>
      ))}
      {onGroupByChange && groupBy !== undefined && (
        <>
          <div className="toolbar-more-label">Group by</div>
          {GROUP_BY_OPTIONS.map((opt) => (
            <MenuItem
              key={opt.value}
              role="menuitemradio"
              checked={groupBy === opt.value}
              onSelect={() => onGroupByChange(opt.value)}
            >
              {opt.label}
            </MenuItem>
          ))}
        </>
      )}
      {onKindFilterChange && kindFilter !== undefined && (
        <>
          <div className="toolbar-more-label">Media type</div>
          {KIND_FILTER_OPTIONS.map((opt) => (
            <MenuItem
              key={opt.value}
              role="menuitemradio"
              checked={kindFilter === opt.value}
              onSelect={() => onKindFilterChange(opt.value)}
            >
              {opt.label}
            </MenuItem>
          ))}
        </>
      )}
      {onLocationFilterChange && locationFilter !== undefined && locations && (
        <>
          <div className="toolbar-more-label">Location</div>
          <MenuItem
            role="menuitemradio"
            checked={locationFilter === 'all'}
            onSelect={() => onLocationFilterChange('all')}
          >
            All locations
          </MenuItem>
          {buildLocationTree(locations).flatMap(({ location, children }) => [
            <MenuItem
              key={location.id}
              role="menuitemradio"
              checked={locationFilter === location.id}
              onSelect={() => onLocationFilterChange(location.id)}
            >
              {locationFilterLabel(location)}
            </MenuItem>,
            ...children.map((child) => (
              <MenuItem
                key={child.id}
                role="menuitemradio"
                checked={locationFilter === child.id}
                onSelect={() => onLocationFilterChange(child.id)}
              >
                {locationFilterLabel(child, 1)}
              </MenuItem>
            )),
          ])}
        </>
      )}
      {onBackupSourceFilterChange && backupSourceFilter !== undefined && (
        <>
          <div className="toolbar-more-label">Backup source</div>
          {BACKUP_SOURCE_OPTIONS.map((opt) => (
            <MenuItem
              key={opt.value}
              role="menuitemradio"
              checked={backupSourceFilter === opt.value}
              onSelect={() => onBackupSourceFilterChange(opt.value)}
            >
              {opt.label}
            </MenuItem>
          ))}
        </>
      )}
    </>
  );
}
