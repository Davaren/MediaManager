import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import { bypassStartupLibraryPhotos } from '../shared/startupBypass';
import { photosFilterKey } from '../shared/filterKey';
import { LIBRARY_PAGE_SIZE } from '../shared/photoPagination';
import type { PhotoSection, PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../shared/types';
import { boundaryTitleForIndex } from '../shared/sectionLayout';
import { PHOTO_QUERY_GC_TIME_MS, seedPhotos, evictPhotos } from './photoCache';
import { prefetchPhotoThumbs } from '../media/thumbPrefetch';

export const WINDOW_BUFFER_PAGES = 3;

interface LoadedRange {
  start: number;
  end: number;
}

function mergeRanges(ranges: LoadedRange[]): LoadedRange[] {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a.start - b.start);
  const merged: LoadedRange[] = [sorted[0]!];
  for (let i = 1; i < sorted.length; i++) {
    const cur = sorted[i]!;
    const last = merged[merged.length - 1]!;
    if (cur.start <= last.end) {
      last.end = Math.max(last.end, cur.end);
    } else {
      merged.push({ ...cur });
    }
  }
  return merged;
}

function rangeCovers(ranges: LoadedRange[], start: number, end: number): boolean {
  for (const range of ranges) {
    if (range.start <= start && range.end >= end) return true;
  }
  return false;
}

function gapsInRange(ranges: LoadedRange[], start: number, end: number): LoadedRange[] {
  const sorted = mergeRanges(ranges);
  const gaps: LoadedRange[] = [];
  let cursor = start;
  for (const range of sorted) {
    if (range.end <= start) continue;
    if (range.start >= end) break;
    if (range.start > cursor) gaps.push({ start: cursor, end: Math.min(range.start, end) });
    cursor = Math.max(cursor, range.end);
    if (cursor >= end) break;
  }
  if (cursor < end) gaps.push({ start: cursor, end });
  return gaps;
}

function stripPaging(options: PhotosQueryOptions): PhotosQueryOptions {
  const { limit: _limit, offset: _offset, ...rest } = options;
  return rest;
}

function sectionsFromSparse(
  sortedIds: string[],
  sparse: Map<number, PhotoSummary>,
  boundaries: SectionBoundary[],
  start: number,
  end: number,
  groupBy: PhotosQueryOptions['groupBy'],
): PhotoSection[] {
  if (groupBy === 'none' || boundaries.length === 0) {
    const photos: PhotoSummary[] = [];
    for (let i = start; i < end; i++) {
      const photo = sparse.get(i);
      if (photo) photos.push(photo);
    }
    return photos.length > 0 ? [{ title: '', photos }] : [];
  }

  const sections: PhotoSection[] = [];
  let current: PhotoSection | null = null;
  for (let i = start; i < end; i++) {
    const photo = sparse.get(i);
    if (!photo) continue;
    const title = boundaryTitleForIndex(boundaries, i);
    if (!current || current.title !== title) {
      current = { title, photos: [] };
      sections.push(current);
    }
    current.photos.push(photo);
  }
  return sections;
}

export interface UsePhotoWindowResult {
  filterKey: string;
  total: number;
  sectionBoundaries: SectionBoundary[];
  sortedIds: string[];
  sparse: Map<number, PhotoSummary>;
  loadedCount: number;
  sections: PhotoSection[];
  loading: boolean;
  loadingWindow: boolean;
  error: string | null;
  refresh: () => Promise<void>;
  refreshInPlace: () => Promise<void>;
  removePhotos: (ids: string[]) => void;
  patchSparsePhotos: (updates: PhotoSummary[]) => void;
  ensureRange: (start: number, end: number) => Promise<void>;
  ensureLoadedIndex: (flatIndex: number) => Promise<void>;
  evictOutside: (anchor: number) => void;
  getPhotoAt: (index: number) => PhotoSummary | undefined;
  setAnchorOffset: (offset: number) => void;
  resetScrollKey: number;
}

export function usePhotoWindow(
  options: PhotosQueryOptions,
  enabled = true,
): UsePhotoWindowResult {
  const queryClient = useQueryClient();
  const queryEnabled = enabled && !bypassStartupLibraryPhotos();
  const baseOptions = useMemo(() => stripPaging(options), [photosFilterKey(options)]);
  const filterKey = photosFilterKey(baseOptions);
  const groupBy = baseOptions.groupBy ?? 'none';

  const [sortedIds, setSortedIds] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [sectionBoundaries, setSectionBoundaries] = useState<SectionBoundary[]>([]);
  const [sparse, setSparse] = useState<Map<number, PhotoSummary>>(() => new Map());
  const [loadedRanges, setLoadedRanges] = useState<LoadedRange[]>([]);
  const [loading, setLoading] = useState(false);
  const [loadingWindow, setLoadingWindow] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [resetScrollKey, setResetScrollKey] = useState(0);

  const sortedIdsRef = useRef(sortedIds);
  const loadedRangesRef = useRef(loadedRanges);
  const totalRef = useRef(total);
  const inFlightRef = useRef<Promise<void> | null>(null);
  const fetchGenRef = useRef(0);
  const loadedFilterKeyRef = useRef<string | null>(null);
  const loadSnapshotRef = useRef<(options?: { preserveScroll?: boolean }) => Promise<void>>(
    async () => {},
  );

  sortedIdsRef.current = sortedIds;
  loadedRangesRef.current = loadedRanges;
  totalRef.current = total;

  const loadSnapshot = useCallback(async (options?: { preserveScroll?: boolean }) => {
    const gen = ++fetchGenRef.current;
    if (!options?.preserveScroll) {
      setLoading(true);
    }
    setError(null);
    try {
      const snapshot = await api.queryPhotosSnapshot(baseOptions);
      if (gen !== fetchGenRef.current) return;
      setSortedIds(snapshot.sortedIds ?? []);
      setTotal(snapshot.total);
      setSectionBoundaries(snapshot.sectionBoundaries);
      loadedFilterKeyRef.current = filterKey;
      if (options?.preserveScroll) {
        setSparse((prev) => {
          const ids = snapshot.sortedIds ?? [];
          const idToIndex = new Map(ids.map((id, index) => [id, index]));
          const next = new Map<number, PhotoSummary>();
          for (const [idx, photo] of prev) {
            const newIdx = idToIndex.get(photo.id);
            if (newIdx !== undefined) next.set(newIdx, photo);
          }
          return next;
        });
      } else {
        setSparse(new Map());
        setLoadedRanges([]);
        setResetScrollKey((k) => k + 1);
      }
    } catch (e) {
      if (gen !== fetchGenRef.current) return;
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      if (gen === fetchGenRef.current && !options?.preserveScroll) setLoading(false);
    }
  }, [baseOptions, filterKey]);

  loadSnapshotRef.current = loadSnapshot;

  useEffect(() => {
    if (!queryEnabled) return;
    if (
      loadedFilterKeyRef.current === filterKey &&
      (sortedIdsRef.current.length > 0 || totalRef.current > 0)
    ) {
      return;
    }
    void loadSnapshotRef.current();
  }, [queryEnabled, filterKey]);

  const listLength = sortedIds.length > 0 ? sortedIds.length : total;

  const fetchWindow = useCallback(
    async (start: number, end: number) => {
      const cap = listLength;
      const clampedStart = Math.max(0, Math.min(start, cap));
      const clampedEnd = Math.max(clampedStart, Math.min(end, cap));
      if (clampedEnd <= clampedStart) return;

      const gaps = gapsInRange(loadedRangesRef.current, clampedStart, clampedEnd);
      if (gaps.length === 0) return;

      setLoadingWindow(true);
      try {
        await Promise.all(
          gaps.map(async (gap) => {
            let offset = gap.start;
            while (offset < gap.end) {
              const limit = Math.min(LIBRARY_PAGE_SIZE, gap.end - offset);
              const result = await api.queryPhotos({
                ...baseOptions,
                offset,
                limit,
              });
              seedPhotos(queryClient, result.sections.flatMap((s) => s.photos));
              setSparse((prev) => {
                const next = new Map(prev);
                let idx = offset;
                for (const section of result.sections) {
                  for (const photo of section.photos) {
                    next.set(idx, photo);
                    idx++;
                  }
                }
                return next;
              });
              prefetchPhotoThumbs(result.sections.flatMap((section) => section.photos));
              offset += limit;
            }
          }),
        );
        setLoadedRanges((prev) => mergeRanges([...prev, ...gaps]));
      } finally {
        setLoadingWindow(false);
      }
    },
    [baseOptions, queryClient, listLength],
  );

  const ensureRange = useCallback(
    async (start: number, end: number) => {
      const cap = sortedIdsRef.current.length > 0 ? sortedIdsRef.current.length : total;
      const clampedStart = Math.max(0, Math.min(start, cap));
      const clampedEnd = Math.max(clampedStart, Math.min(end, cap));
      if (rangeCovers(loadedRangesRef.current, clampedStart, clampedEnd)) return;
      const run = async () => {
        await fetchWindow(clampedStart, clampedEnd);
      };
      if (inFlightRef.current) await inFlightRef.current;
      const promise = run();
      inFlightRef.current = promise;
      try {
        await promise;
      } finally {
        if (inFlightRef.current === promise) inFlightRef.current = null;
      }
    },
    [fetchWindow],
  );

  const ensureLoadedIndex = useCallback(
    async (flatIndex: number) => {
      const buffer = LIBRARY_PAGE_SIZE;
      await ensureRange(
        Math.max(0, flatIndex - buffer),
        Math.min((sortedIdsRef.current.length > 0 ? sortedIdsRef.current.length : total), flatIndex + buffer + 1),
      );
    },
    [ensureRange, total],
  );

  const evictOutside = useCallback((anchor: number) => {
    const buffer = LIBRARY_PAGE_SIZE * WINDOW_BUFFER_PAGES;
    const keepStart = Math.max(0, anchor - buffer);
    const keepEnd = anchor + buffer;

    const evictedIds: string[] = [];
    setSparse((prev) => {
      let changed = false;
      const next = new Map<number, PhotoSummary>();
      for (const [idx, photo] of prev) {
        if (idx >= keepStart && idx <= keepEnd) {
          next.set(idx, photo);
        } else {
          evictedIds.push(photo.id);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
    if (evictedIds.length > 0) evictPhotos(queryClient, evictedIds);

    setLoadedRanges((prev) => {
      const trimmed = mergeRanges(prev)
        .map((r) => ({
          start: Math.max(r.start, keepStart),
          end: Math.min(r.end, keepEnd),
        }))
        .filter((r) => r.end > r.start);
      if (
        trimmed.length === prev.length &&
        trimmed.every((r, i) => r.start === prev[i]!.start && r.end === prev[i]!.end)
      ) {
        return prev;
      }
      return trimmed;
    });
  }, [queryClient]);

  const removePhotos = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const removeSet = new Set(ids);
      const prevIds = sortedIdsRef.current;
      const nextIds = prevIds.filter((id) => !removeSet.has(id));
      if (nextIds.length === prevIds.length) return;

      sortedIdsRef.current = nextIds;
      setSortedIds(nextIds);
      setTotal(nextIds.length);
      setSparse((prevSparse) => {
        const idToPhoto = new Map<string, PhotoSummary>();
        for (const photo of prevSparse.values()) {
          if (!removeSet.has(photo.id)) idToPhoto.set(photo.id, photo);
        }
        const nextSparse = new Map<number, PhotoSummary>();
        for (let i = 0; i < nextIds.length; i++) {
          const photo = idToPhoto.get(nextIds[i]!);
          if (photo) nextSparse.set(i, photo);
        }
        return nextSparse;
      });
      setLoadedRanges([]);
      evictPhotos(queryClient, ids);
    },
    [queryClient],
  );

  const patchSparsePhotos = useCallback((updates: PhotoSummary[]) => {
    if (updates.length === 0) return;
    const byId = new Map(updates.map((photo) => [photo.id, photo]));
    setSparse((prev) => {
      let changed = false;
      const next = new Map(prev);
      for (const [idx, photo] of prev) {
        const patch = byId.get(photo.id);
        if (patch) {
          next.set(idx, patch);
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, []);

  const refresh = useCallback(async () => {
    await loadSnapshot();
    await ensureRange(0, LIBRARY_PAGE_SIZE);
  }, [loadSnapshot, ensureRange]);

  const refreshInPlace = useCallback(async () => {
    await loadSnapshot({ preserveScroll: true });
  }, [loadSnapshot]);

  useEffect(() => {
    if (!enabled || loading || total === 0) return;
    void ensureRange(0, LIBRARY_PAGE_SIZE);
  }, [enabled, loading, total, filterKey, ensureRange]);

  const loadedCount = sparse.size;

  const sections = useMemo(() => {
    if (sparse.size === 0) return [];
    const indices = [...sparse.keys()].sort((a, b) => a - b);
    const start = indices[0] ?? 0;
    const end = (indices[indices.length - 1] ?? 0) + 1;
    return sectionsFromSparse(sortedIds, sparse, sectionBoundaries, start, end, groupBy);
  }, [sparse, sortedIds, sectionBoundaries, groupBy]);

  const getPhotoAt = useCallback((index: number) => sparse.get(index), [sparse]);

  return {
    filterKey,
    total,
    sectionBoundaries,
    sortedIds,
    sparse,
    loadedCount,
    sections,
    loading,
    loadingWindow,
    error,
    refresh,
    refreshInPlace,
    removePhotos,
    patchSparsePhotos,
    ensureRange,
    ensureLoadedIndex,
    evictOutside,
    getPhotoAt,
    setAnchorOffset: () => {},
    resetScrollKey,
  };
}
