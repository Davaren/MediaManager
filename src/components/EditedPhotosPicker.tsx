import { useEffect, useMemo, useState } from 'react';
import type { ManagedLocation, PhotoSummary, SortMode } from '../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../shared/viewMode';
import { usePhotoWindow } from '../hooks/usePhotoWindow';
import LibraryToolbar from './LibraryToolbar';
import { ToolbarGroup } from './ui/Toolbar';
import PhotoGrid from './PhotoGrid';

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
  const [debouncedSearch, setDebouncedSearch] = useState('');

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(searchQuery), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);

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

  const {
    sections: rawSections,
    total: rawTotal,
    sectionBoundaries,
    getPhotoAt,
    ensureRange,
    evictOutside,
    ensureLoadedIndex,
    resetScrollKey,
    loadingWindow,
    loadedCount,
  } = usePhotoWindow(queryOptions);

  const sections = useMemo(() => {
    if (!editedOnly) return rawSections;
    return rawSections
      .map((section) => ({
        ...section,
        photos: section.photos.filter((p) => p.hasEdits),
      }))
      .filter((section) => section.photos.length > 0);
  }, [rawSections, editedOnly]);

  const total = editedOnly
    ? sections.reduce((n, section) => n + section.photos.length, 0)
    : rawTotal;

  const handleViewMode = (mode: LibraryViewMode) => {
    setViewMode(mode);
    saveViewMode(mode);
  };

  const photoById = (photoId: string) =>
    sections.flatMap((s) => s.photos).find((p) => p.id === photoId);

  const openPhoto = (photoId: string) => {
    const photo = photoById(photoId);
    if (photo) onEdit(photo);
  };

  const selectedPhoto = selectedId ? photoById(selectedId) : undefined;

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
        searchResultCount={debouncedSearch.trim() ? (editedOnly ? total : rawTotal) : undefined}
        aria-label="Image editor controls"
        startSlot={
          <>
            <span className="count-pill">
              {total.toLocaleString()} photo{total === 1 ? '' : 's'}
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
      {total === 0 ? (
        <div className="empty-state empty-state-filtered">
          <h2>{editedOnly ? 'No edited photos' : 'No photos to edit'}</h2>
          <p>
            {editedOnly
              ? 'Save edits from the image editor to see them here.'
              : 'Add a managed location in the sidebar, then pick a photo to edit.'}
          </p>
        </div>
      ) : (
        <div className="library-body">
          <PhotoGrid
            sections={sections}
            sectionBoundaries={sectionBoundaries}
            getPhotoAt={getPhotoAt}
            viewMode={viewMode}
            totalCount={total}
            loadedCount={loadedCount}
            loadingMore={loadingWindow}
            onEnsureRange={ensureRange}
            onEvictOutside={evictOutside}
            onEnsureLoaded={ensureLoadedIndex}
            resetScrollKey={resetScrollKey}
            selectedPhotoId={selectedId}
            selectedIds={selectedId ? new Set([selectedId]) : new Set()}
            onPreview={setSelectedId}
            onOpen={openPhoto}
            onSelect={(photo) => setSelectedId(photo.id)}
            onEdit={onEdit}
          />
        </div>
      )}
      </div>
    </div>
  );
}
