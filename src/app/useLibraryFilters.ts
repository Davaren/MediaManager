import { useCallback, useState } from 'react';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  SortMode,
} from '../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../shared/viewMode';

export function useLibraryFilters() {
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [backupSourceFilter, setBackupSourceFilter] = useState<BackupSourceFilter>('all');
  const [personFilter, setPersonFilter] = useState<string | null>(null);
  const [tagFilter, setTagFilter] = useState<string | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>(loadViewMode);

  const handleLibraryViewMode = useCallback((mode: LibraryViewMode) => {
    setLibraryViewMode(mode);
    saveViewMode(mode);
  }, []);

  return {
    sortMode,
    setSortMode,
    groupBy,
    setGroupBy,
    kindFilter,
    setKindFilter,
    locationFilter,
    setLocationFilter,
    backupSourceFilter,
    setBackupSourceFilter,
    personFilter,
    setPersonFilter,
    tagFilter,
    setTagFilter,
    searchQuery,
    setSearchQuery,
    libraryViewMode,
    handleLibraryViewMode,
  };
}
