import { useCallback, useMemo, useState } from 'react';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { loadLayoutPrefs } from '../shared/layoutPrefs';
import type { SortMode } from '../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../shared/viewMode';
import type { LibrarySessionValue } from '../context/LibrarySessionContext';

interface Options {
  initialLocationFilter?: string;
  onOpenPhoto?: (photoId: string) => void;
}

export function useLibrarySessionController(options: Options = {}): LibrarySessionValue {
  const [searchQuery, setSearchQuery] = useState('');
  const debouncedSearch = useDebouncedValue(searchQuery, 250);
  const [locationFilter, setLocationFilter] = useState(options.initialLocationFilter ?? 'all');
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [viewMode, setViewModeState] = useState<LibraryViewMode>(() => loadViewMode());
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [previewPhotoId, setPreviewPhotoId] = useState<string | null>(null);
  const [previewPanelOpen, setPreviewPanelOpen] = useState(() => loadLayoutPrefs().previewPanelOpen);

  const setViewMode = useCallback((mode: LibraryViewMode) => {
    setViewModeState(mode);
    saveViewMode(mode);
  }, []);

  const onPreview = useCallback((photoId: string) => {
    setPreviewPhotoId(photoId);
    setPreviewPanelOpen(true);
  }, []);

  const onOpen = useCallback(
    (photoId: string) => {
      options.onOpenPhoto?.(photoId);
    },
    [options.onOpenPhoto],
  );

  return useMemo(
    () => ({
      searchQuery,
      debouncedSearch,
      locationFilter,
      sortMode,
      viewMode,
      selectedIds,
      previewPhotoId,
      previewPanelOpen,
      setSearchQuery,
      setLocationFilter,
      setSortMode,
      setViewMode,
      setSelectedIds,
      setPreviewPhotoId,
      setPreviewPanelOpen,
      onPreview,
      onOpen,
    }),
    [
      searchQuery,
      debouncedSearch,
      locationFilter,
      sortMode,
      viewMode,
      selectedIds,
      previewPhotoId,
      previewPanelOpen,
      setViewMode,
      onPreview,
      onOpen,
    ],
  );
}
