import { useQueryClient } from '@tanstack/react-query';
import { useMemo } from 'react';
import { api } from '../../api';
import { photosFilterKey } from '../../shared/filterKey';
import { LIBRARY_PAGE_SIZE } from '../../shared/photoPagination';
import type { PhotosQueryOptions, PhotoSummary } from '../../shared/types';
import type { PatchablePagedStoreConfig } from '../../patchableStore/types';
import { evictPhotos, seedPhotos } from '../photo-cache';
import { prefetchPhotoThumbs } from '../../media/thumbPrefetch';
import { EMPTY_PHOTOS_SESSION_META, type PhotosSessionMeta } from './types';

function stripPaging(options: PhotosQueryOptions): PhotosQueryOptions {
  const { limit: _limit, offset: _offset, ...rest } = options;
  return rest;
}

export function photosSessionKey(
  options: PhotosQueryOptions,
  hideNsfwFromSettings = true,
): string {
  return `${photosFilterKey(stripPaging(options))}:hideNsfw:${hideNsfwFromSettings !== false}`;
}

export function createPhotosStoreConfig(
  queryClient: ReturnType<typeof useQueryClient>,
  hideNsfwFromSettings = true,
): PatchablePagedStoreConfig<PhotoSummary, PhotosQueryOptions, PhotosSessionMeta> {
  return {
    sessionKey: (query) => photosSessionKey(query, hideNsfwFromSettings),
    pageSize: LIBRARY_PAGE_SIZE,
    getItemId: (photo) => photo.id,

    bootstrap: async (query) => {
      const result = await api.queryPhotosBootstrap(stripPaging(query));
      return {
        total: result.total,
        meta: { sectionBoundaries: result.sectionBoundaries },
        page: { offset: result.page.offset, items: result.page.photos },
      };
    },

    fetchPage: async (query, pageNum) => {
      const offset = pageNum * LIBRARY_PAGE_SIZE;
      const result = await api.queryPhotos({
        ...stripPaging(query),
        offset,
        limit: LIBRARY_PAGE_SIZE,
      });
      return result.sections.flatMap((s) => s.photos);
    },

    resolveIndices: async (query, ids) => {
      const result = await api.queryPhotoIndices(stripPaging(query), ids);
      return result.indices;
    },

    onItemsLoaded: (items) => {
      seedPhotos(queryClient, items);
      prefetchPhotoThumbs(items);
    },

    onItemsEvicted: (ids) => {
      evictPhotos(queryClient, ids);
    },

    refreshMeta: async (query) => {
      const snapshot = await api.queryPhotosSnapshot(stripPaging(query));
      return { sectionBoundaries: snapshot.sectionBoundaries };
    },
  };
}

export function usePhotosStoreConfig(
  hideNsfwFromSettings = true,
): PatchablePagedStoreConfig<PhotoSummary, PhotosQueryOptions, PhotosSessionMeta> {
  const queryClient = useQueryClient();
  return useMemo(
    () => createPhotosStoreConfig(queryClient, hideNsfwFromSettings),
    [queryClient, hideNsfwFromSettings],
  );
}

export { EMPTY_PHOTOS_SESSION_META };
