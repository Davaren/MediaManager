import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import { api } from '../api';
import { LIBRARY_PAGE_SIZE, mergePhotoSections } from '../shared/photoPagination';
import type { GroupBy, PhotoSection, PhotosQueryOptions } from '../shared/types';

interface UsePhotoQueryResult {
  sections: PhotoSection[];
  total: number;
  hasMore: boolean;
  loading: boolean;
  loadingMore: boolean;
  refresh: () => Promise<void>;
  loadMore: () => Promise<void>;
  setSections: Dispatch<SetStateAction<PhotoSection[]>>;
}

function stripPaging(options: PhotosQueryOptions): PhotosQueryOptions {
  const { limit: _limit, offset: _offset, ...rest } = options;
  return rest;
}

function shouldLoadIncrementally(options: PhotosQueryOptions): boolean {
  return !options.photoIds || options.photoIds.length === 0;
}

export function usePhotoQuery(
  options: PhotosQueryOptions,
  enabled = true,
): UsePhotoQueryResult {
  const [sections, setSections] = useState<PhotoSection[]>([]);
  const [total, setTotal] = useState(0);
  const [hasMore, setHasMore] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const loadedCountRef = useRef(0);

  const optionsKey = JSON.stringify(options);
  const baseOptions = useMemo(() => stripPaging(options), [optionsKey]);
  const incremental = shouldLoadIncrementally(baseOptions);
  const groupBy = (baseOptions.groupBy ?? 'none') as GroupBy;

  const refresh = useCallback(async () => {
    if (!enabled) return;
    setLoading(true);
    loadedCountRef.current = 0;
    try {
      const result = await api.queryPhotos(
        incremental
          ? { ...baseOptions, limit: LIBRARY_PAGE_SIZE, offset: 0 }
          : baseOptions,
      );
      setSections(result.sections);
      setTotal(result.total);
      setHasMore(incremental ? (result.hasMore ?? false) : false);
      loadedCountRef.current = result.sections.reduce((n, s) => n + s.photos.length, 0);
    } finally {
      setLoading(false);
    }
  }, [enabled, incremental, baseOptions]);

  const loadMore = useCallback(async () => {
    if (!enabled || !incremental || !hasMore || loadingMore || loading) return;
    setLoadingMore(true);
    try {
      const result = await api.queryPhotos({
        ...baseOptions,
        limit: LIBRARY_PAGE_SIZE,
        offset: loadedCountRef.current,
      });
      const incoming = result.sections.flatMap((s) => s.photos);
      if (incoming.length > 0) {
        setSections((prev) => mergePhotoSections(prev, incoming, groupBy));
        loadedCountRef.current += incoming.length;
      }
      setTotal(result.total);
      setHasMore(result.hasMore ?? false);
    } finally {
      setLoadingMore(false);
    }
  }, [enabled, incremental, hasMore, loadingMore, loading, baseOptions, groupBy]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (!enabled) return;
    return api.onPhotosChanged(() => void refresh());
  }, [enabled, refresh]);

  return {
    sections,
    total,
    hasMore,
    loading,
    loadingMore,
    refresh,
    loadMore,
    setSections,
  };
}
