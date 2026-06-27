import { useCallback, useMemo, useState } from 'react';
import type { ManagedLocation, PhotoSummary, SortMode } from '../../../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../../../shared/viewMode';
import { useLibraryGrid } from '@kernel/library-grid';
import { useDebouncedValue } from '../../../hooks/useDebouncedValue';
import LibraryToolbar from './LibraryToolbar';
import { ToolbarGroup } from '../../../components/ui/Toolbar';
import WindowedMediaGrid from '../../../components/WindowedMediaGrid';

interface Props {
  locations: ManagedLocation[];
  onEdit: (photo: PhotoSummary) => void;
  leadingSlot?: React.ReactNode;
}

export default function EditedPhotosPicker({ locations, onEdit, leadingSlot }: Props) {
  const [locationFilter, setLocationFilter] = useState('all');
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [editedOnly, setEditedOnly] = useState(false);
  const [viewMode, setViewMode] = useState<LibraryViewMode>(() => loadViewMode());
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 250);

  const queryOptions = useMemo(
    () => ({
      locationIds: locationFilter === 'all' ? undefined : [locationFilter],
      kind: 'photo' as const,
      sort: sortMode,
      groupBy: 'none' as const,
      search: debouncedSearch.trim() || undefined,
    }),
    [locationFilter, sortMode, debouncedSearch],
  );

  const store = useLibraryGrid(queryOptions);

  const displayTotal = useMemo(() => {
    if (!editedOnly) return store.total;
    let count = 0;
    for (let i = 0; i < store.total; i++) {
      const photo = store.getPhotoAt(i);
      if (photo?.hasEdits) count++;
    }
    return count;
  }, [editedOnly, store.total, store.loadedCount, store.getPhotoAt]);

  const photoById = useCallback(
    (photoId: string) => {
      for (let i = 0; i < store.total; i++) {
        const photo = store.getPhotoAt(i);
        if (photo?.id === photoId) {
          if (editedOnly && !photo.hasEdits) return undefined;
          return photo;
        }
      }
      return undefined;
    },
    [store.total, store.getPhotoAt, editedOnly],
  );

  const openPhoto = (photoId: string) => {
    const photo = photoById(photoId);
    if (photo) onEdit(photo);
  };

  const selectedPhoto = selectedId ? photoById(selectedId) : undefined;

  const handleViewMode = (mode: LibraryViewMode) => {
    setViewMode(mode);
    saveViewMode(mode);
  };

  const showEmpty = store.total === 0 || (editedOnly && !store.loading && displayTotal === 0);

  return (
    <div className="library-panel">
      <LibraryToolbar
        title="Image Editor"
        leadingSlot={leadingSlot}
        viewMode={viewMode}
        onViewModeChange={handleViewMode}
        sortMode={sortMode}
        onSortModeChange={setSortMode}
        locationFilter={locationFilter}
        onLocationFilterChange={setLocationFilter}
        locations={locations}
        editedOnly={editedOnly}
        onEditedOnlyChange={setEditedOnly}
        searchQuery={searchQuery}
        onSearchQueryChange={setSearchQuery}
        searchResultCount={debouncedSearch.trim() ? (editedOnly ? displayTotal : store.total) : undefined}
        aria-label="Image editor controls"
        startSlot={
          <>
            <span className="count-pill">
              {(editedOnly ? displayTotal : store.total).toLocaleString()} photo
              {(editedOnly ? displayTotal : store.total) === 1 ? '' : 's'}
            </span>
            <span className="editor-view-hint">Double-click a photo to edit</span>
          </>
        }
        endSlot={
          selectedPhoto ? (
            <ToolbarGroup label="Edit actions">
              <button type="button" className="button-primary" onClick={() => openPhoto(selectedId!)}>
                Edit {selectedPhoto.name}
              </button>
            </ToolbarGroup>
          ) : undefined
        }
      />

      <div className="library-panel-body">
        {showEmpty ? (
          <div className="empty-state empty-state-filtered">
            <h2>{editedOnly ? 'No edited photos' : 'No photos to edit'}</h2>
            <p>
              {editedOnly
                ? 'Save edits from the image editor to see them here.'
                : 'Add a managed location in the sidebar, then pick a photo to edit.'}
            </p>
          </div>
        ) : (
          <WindowedMediaGrid
            queryOptions={queryOptions}
            store={store}
            viewMode={viewMode}
            selectedPhotoId={selectedId}
            selectedIds={selectedId ? new Set([selectedId]) : new Set()}
            onPreview={setSelectedId}
            onOpen={openPhoto}
            onSelect={(photo) => setSelectedId(photo.id)}
            onEdit={onEdit}
          />
        )}
      </div>
    </div>
  );
}
