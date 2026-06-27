import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import type { PhotoSummary } from '../shared/types';
import { fetchPhotosByIds, photosMapFromCache, PHOTO_QUERY_GC_TIME_MS } from '@kernel/photo-cache';

function stableIdsKey(photoIds: string[]): string {
  return [...new Set(photoIds)].sort().join('\0');
}

export function usePhotoLookup(photoIds: string[]): {
  photosById: ReadonlyMap<string, PhotoSummary>;
  loading: boolean;
} {
  const queryClient = useQueryClient();
  const uniqueIds = useMemo(() => [...new Set(photoIds)], [photoIds]);
  const idsKey = useMemo(() => stableIdsKey(uniqueIds), [uniqueIds]);

  const query = useQuery({
    queryKey: ['photos', 'lookup', idsKey],
    queryFn: () => fetchPhotosByIds(queryClient, uniqueIds),
    enabled: uniqueIds.length > 0,
    staleTime: 30_000,
    gcTime: PHOTO_QUERY_GC_TIME_MS,
  });

  const photosById = useMemo(() => {
    if (query.data) return query.data as ReadonlyMap<string, PhotoSummary>;
    return photosMapFromCache(queryClient, uniqueIds);
  }, [query.data, queryClient, uniqueIds]);

  return {
    photosById,
    loading: query.isLoading || query.isFetching,
  };
}
