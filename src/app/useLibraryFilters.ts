import { useCallback, useState } from 'react';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  PersonMatchMode,
  SortMode,
} from '../shared/types';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../shared/viewMode';

export function useLibraryFilters() {
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [backupSourceFilter, setBackupSourceFilter] = useState<BackupSourceFilter>('all');
  const [personFilters, setPersonFilters] = useState<string[]>([]);
  const [personMatch, setPersonMatch] = useState<PersonMatchMode>('any');
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [hasFacesFilter, setHasFacesFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [dateFromMs, setDateFromMs] = useState<number | undefined>();
  const [dateToMs, setDateToMs] = useState<number | undefined>();
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>(loadViewMode);

  const setPersonFilter = useCallback((id: string | null) => {
    setPersonFilters(id ? [id] : []);
  }, []);

  const addPersonFilter = useCallback((id: string) => {
    setPersonFilters((prev) => (prev.includes(id) ? prev : [...prev, id]));
  }, []);

  const removePersonFilter = useCallback((id: string) => {
    setPersonFilters((prev) => prev.filter((p) => p !== id));
  }, []);

  const setTagFilter = useCallback((tag: string | null) => {
    setTagFilters(tag ? [tag] : []);
  }, []);

  const addTagFilter = useCallback((tag: string) => {
    setTagFilters((prev) => (prev.includes(tag) ? prev : [...prev, tag]));
  }, []);

  const removeTagFilter = useCallback((tag: string) => {
    setTagFilters((prev) => prev.filter((t) => t !== tag));
  }, []);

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
    personFilters,
    setPersonFilters,
    personFilter: personFilters[0] ?? null,
    setPersonFilter,
    addPersonFilter,
    removePersonFilter,
    personMatch,
    setPersonMatch,
    tagFilters,
    setTagFilters,
    tagFilter: tagFilters[0] ?? null,
    setTagFilter,
    addTagFilter,
    removeTagFilter,
    hasFacesFilter,
    setHasFacesFilter,
    searchQuery,
    setSearchQuery,
    dateFromMs,
    setDateFromMs,
    dateToMs,
    setDateToMs,
    libraryViewMode,
    handleLibraryViewMode,
  };
}
