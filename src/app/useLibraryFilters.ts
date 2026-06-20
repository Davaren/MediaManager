import { useCallback, useMemo, useState } from 'react';
import type {
  BackupSourceFilter,
  GroupBy,
  KindFilter,
  PersonMatchMode,
  SortMode,
} from '../shared/types';
import {
  defaultLibrarySearchState,
  fromPhotosQueryOptions,
  mergeLibrarySearchState,
  normalizeLibrarySearchState,
  toPhotosQueryOptions,
  type LibrarySearchState,
} from '../shared/librarySearch';
import { loadViewMode, saveViewMode, type LibraryViewMode } from '../shared/viewMode';

export function useLibraryFilters() {
  const [sortMode, setSortMode] = useState<SortMode>('date-desc');
  const [groupBy, setGroupBy] = useState<GroupBy>('none');
  const [kindFilter, setKindFilter] = useState<KindFilter>('all');
  const [locationFilter, setLocationFilter] = useState<string>('all');
  const [backupSourceFilter, setBackupSourceFilter] = useState<BackupSourceFilter>('all');
  const [personFilters, setPersonFilters] = useState<string[]>([]);
  const [excludePersonFilters, setExcludePersonFilters] = useState<string[]>([]);
  const [personMatch, setPersonMatch] = useState<PersonMatchMode>('all');
  const [tagFilters, setTagFilters] = useState<string[]>([]);
  const [hasFacesFilter, setHasFacesFilter] = useState(false);
  const [hideNsfwFilter, setHideNsfwFilter] = useState(false);
  const [nsfwOnlyFilter, setNsfwOnlyFilter] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [resultLimit, setResultLimit] = useState<number | undefined>();
  const [recencyIntent, setRecencyIntent] = useState(false);
  const [dateFromMs, setDateFromMs] = useState<number | undefined>();
  const [dateToMs, setDateToMs] = useState<number | undefined>();
  const [mappedPeopleCount, setMappedPeopleCount] = useState<number | undefined>();
  const [minRating, setMinRating] = useState<number | undefined>();
  const [maxRating, setMaxRating] = useState<number | undefined>();
  const [tagMatch, setTagMatch] = useState<'any' | 'all' | undefined>();
  const [captionSearch, setCaptionSearch] = useState<string | undefined>();
  const [captionTagOr, setCaptionTagOr] = useState(false);
  const [placeIds, setPlaceIds] = useState<string[]>([]);
  const [placeSearch, setPlaceSearch] = useState<string | undefined>();
  const [hasGeoFilter, setHasGeoFilter] = useState<boolean | undefined>();
  const [geoBounds, setGeoBounds] = useState<import('../shared/types').GeoBounds | undefined>();
  const [showMapView, setShowMapView] = useState(false);
  const [libraryViewMode, setLibraryViewMode] = useState<LibraryViewMode>(loadViewMode);

  const librarySearchState = useMemo(
    (): LibrarySearchState => ({
      rawInput: searchQuery,
      search: searchQuery.trim() || undefined,
      personIds: personFilters.length > 0 ? personFilters : undefined,
      excludePersonIds: excludePersonFilters.length > 0 ? excludePersonFilters : undefined,
      personMatch: personFilters.length > 1 ? personMatch : undefined,
      mappedPeopleCount,
      minRating,
      maxRating,
      tags: tagFilters.length > 0 ? tagFilters : undefined,
      tagMatch,
      captionSearch: captionSearch?.trim() || undefined,
      captionTagOr: captionTagOr || undefined,
      hasFaces: hasFacesFilter || undefined,
      hideNsfw: hideNsfwFilter || undefined,
      nsfwOnly: nsfwOnlyFilter || undefined,
      kind: kindFilter,
      backupSource: backupSourceFilter,
      dateFromMs,
      dateToMs,
      placeIds: placeIds.length > 0 ? placeIds : undefined,
      placeSearch,
      hasGeo: hasGeoFilter,
      geoBounds,
      sort: sortMode,
      groupBy,
      resultLimit,
      recencyIntent: recencyIntent || undefined,
    }),
    [
      searchQuery,
      personFilters,
      excludePersonFilters,
      personMatch,
      mappedPeopleCount,
      minRating,
      maxRating,
      tagFilters,
      tagMatch,
      captionSearch,
      captionTagOr,
      hasFacesFilter,
      hideNsfwFilter,
      nsfwOnlyFilter,
      kindFilter,
      backupSourceFilter,
      dateFromMs,
      dateToMs,
      placeIds,
      placeSearch,
      hasGeoFilter,
      geoBounds,
      sortMode,
      groupBy,
      resultLimit,
      recencyIntent,
    ],
  );

  const applyLibrarySearchState = useCallback((state: LibrarySearchState) => {
    const next = normalizeLibrarySearchState(state);
    setSearchQuery(next.search ?? '');
    setPersonFilters(next.personIds ?? []);
    setExcludePersonFilters(next.excludePersonIds ?? []);
    setPersonMatch(
      next.personMatch ?? ((next.personIds?.length ?? 0) > 1 ? 'all' : 'any'),
    );
    setMappedPeopleCount(next.mappedPeopleCount);
    setMinRating(next.minRating);
    setMaxRating(next.maxRating);
    setTagFilters(next.tags ?? []);
    setTagMatch(next.tagMatch);
    setCaptionSearch(next.captionSearch);
    setCaptionTagOr(next.captionTagOr === true);
    setHasFacesFilter(next.hasFaces === true);
    setHideNsfwFilter(next.hideNsfw === true);
    setNsfwOnlyFilter(next.nsfwOnly === true);
    setKindFilter(next.kind ?? 'all');
    setBackupSourceFilter(next.backupSource ?? 'all');
    setDateFromMs(next.dateFromMs);
    setDateToMs(next.dateToMs);
    setPlaceIds(next.placeIds ?? []);
    setPlaceSearch(next.placeSearch);
    setHasGeoFilter(next.hasGeo);
    setGeoBounds(next.geoBounds);
    setSortMode(next.sort ?? 'date-desc');
    setGroupBy(next.groupBy ?? 'none');
    setResultLimit(next.resultLimit);
    setRecencyIntent(next.recencyIntent === true);
  }, []);

  const mergeLibrarySearchPatch = useCallback((patch: Partial<LibrarySearchState>) => {
    applyLibrarySearchState(mergeLibrarySearchState(librarySearchState, patch));
  }, [applyLibrarySearchState, librarySearchState]);

  const clearAllLibraryFilters = useCallback(() => {
    const base = defaultLibrarySearchState();
    setSearchQuery('');
    setPersonFilters([]);
    setExcludePersonFilters([]);
    setPersonMatch('all');
    setTagFilters([]);
    setHasFacesFilter(false);
    setHideNsfwFilter(false);
    setNsfwOnlyFilter(false);
    setKindFilter('all');
    setBackupSourceFilter('all');
    setDateFromMs(undefined);
    setDateToMs(undefined);
    setMappedPeopleCount(undefined);
    setMinRating(undefined);
    setMaxRating(undefined);
    setTagMatch(undefined);
    setCaptionSearch(undefined);
    setCaptionTagOr(false);
    setPlaceIds([]);
    setPlaceSearch(undefined);
    setHasGeoFilter(undefined);
    setGeoBounds(undefined);
    setResultLimit(undefined);
    setRecencyIntent(false);
    setSortMode(base.sort ?? 'date-desc');
  }, []);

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
    excludePersonFilters,
    setExcludePersonFilters,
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
    hideNsfwFilter,
    setHideNsfwFilter,
    nsfwOnlyFilter,
    setNsfwOnlyFilter,
    searchQuery,
    setSearchQuery,
    resultLimit,
    setResultLimit,
    recencyIntent,
    setRecencyIntent,
    dateFromMs,
    setDateFromMs,
    dateToMs,
    setDateToMs,
    libraryViewMode,
    handleLibraryViewMode,
    showMapView,
    setShowMapView,
    placeIds,
    setPlaceIds,
    placeSearch,
    setPlaceSearch,
    hasGeoFilter,
    setHasGeoFilter,
    geoBounds,
    setGeoBounds,
    librarySearchState,
    applyLibrarySearchState,
    mergeLibrarySearchPatch,
    clearAllLibraryFilters,
    toPhotosQueryOptions,
    fromPhotosQueryOptions,
  };
}
