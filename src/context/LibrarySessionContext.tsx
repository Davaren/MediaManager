import { createContext, useContext, type ReactNode } from 'react';
import type { PhotoSummary, SortMode } from '../shared/types';
import type { LibraryViewMode } from '../shared/viewMode';

export interface LibrarySessionState {
  searchQuery: string;
  debouncedSearch: string;
  locationFilter: string;
  sortMode: SortMode;
  viewMode: LibraryViewMode;
  selectedIds: Set<string>;
  previewPhotoId: string | null;
  previewPanelOpen: boolean;
}

export interface LibrarySessionActions {
  setSearchQuery: (value: string) => void;
  setLocationFilter: (value: string) => void;
  setSortMode: (value: SortMode) => void;
  setViewMode: (value: LibraryViewMode) => void;
  setSelectedIds: (value: Set<string> | ((prev: Set<string>) => Set<string>)) => void;
  setPreviewPhotoId: (value: string | null) => void;
  setPreviewPanelOpen: (value: boolean) => void;
  onPreview: (photoId: string) => void;
  onOpen: (photoId: string) => void;
  onSelect?: (
    photo: PhotoSummary,
    flatIndex: number,
    modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
  ) => void;
}

export type LibrarySessionValue = LibrarySessionState & LibrarySessionActions;

const LibrarySessionContext = createContext<LibrarySessionValue | null>(null);

export function LibrarySessionProvider({
  value,
  children,
}: {
  value: LibrarySessionValue;
  children: ReactNode;
}) {
  return <LibrarySessionContext.Provider value={value}>{children}</LibrarySessionContext.Provider>;
}

export function useLibrarySession(): LibrarySessionValue {
  const ctx = useContext(LibrarySessionContext);
  if (!ctx) throw new Error('useLibrarySession must be used within LibrarySessionProvider');
  return ctx;
}

export function useOptionalLibrarySession(): LibrarySessionValue | null {
  return useContext(LibrarySessionContext);
}
