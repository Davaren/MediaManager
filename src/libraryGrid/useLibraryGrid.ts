import { useMemo } from 'react';
import { useStartupBypassEnabled } from '../hooks/useBypassToggles';
import { photosFilterKey } from '../shared/filterKey';
import type { PhotosQueryOptions, PhotoSummary, SectionBoundary } from '../shared/types';
import {
  usePatchablePagedStore,
  type UsePatchablePagedStoreResult,
} from '../patchableStore/usePatchablePagedStore';
import type { PatchablePagedStoreController } from '../patchableStore/types';
import { loadedCellIds } from '../patchableStore/patchablePagedStore';
import { usePhotosStoreConfig } from './photosStoreConfig';
import type { PhotosSessionMeta } from './types';
import { EMPTY_PHOTOS_SESSION_META } from './types';

export type LibraryGridController = PatchablePagedStoreController<
  PhotoSummary,
  PhotosSessionMeta
>;

export interface UseLibraryGridResult extends UsePatchablePagedStoreResult<
  PhotoSummary,
  PhotosSessionMeta
> {
  filterKey: string;
  sectionBoundaries: SectionBoundary[];
  getPhotoAt: (index: number) => PhotoSummary | undefined;
}

function stripPaging(options: PhotosQueryOptions): PhotosQueryOptions {
  const { limit: _limit, offset: _offset, ...rest } = options;
  return rest;
}

export function useLibraryGrid(
  options: PhotosQueryOptions,
  enabled = true,
): UseLibraryGridResult {
  const libraryPhotosEnabled = useStartupBypassEnabled('libraryPhotos');
  const queryEnabled = enabled && libraryPhotosEnabled;
  const baseOptions = useMemo(() => stripPaging(options), [photosFilterKey(options)]);
  const filterKey = photosFilterKey(baseOptions);
  const config = usePhotosStoreConfig();

  const store = usePatchablePagedStore(config, baseOptions, {
    enabled: queryEnabled,
    initialMeta: EMPTY_PHOTOS_SESSION_META,
  });

  return {
    ...store,
    filterKey,
    sectionBoundaries: store.meta.sectionBoundaries,
    getPhotoAt: store.getCell,
  };
}

/** Loaded cell ids in flat index order (partial — only loaded window). */
export function useLibraryGridScopeIds(
  store: Pick<UseLibraryGridResult, 'getCell' | 'loadedCount' | 'total'> & {
    cells?: Map<number, PhotoSummary>;
  },
): string[] {
  // When store exposes cells internally we can't access - use getCell scan of loaded range
  // Caller should pass loaded indices from store if needed; fallback empty
  void store;
  return [];
}

export function libraryGridLoadedScopeIds(
  getCell: (index: number) => PhotoSummary | undefined,
  total: number,
): string[] {
  const ids: string[] = [];
  for (let i = 0; i < total; i++) {
    const cell = getCell(i);
    if (cell) ids.push(cell.id);
  }
  return ids;
}

/** Photo ids for a flat index range (only loaded cells are included). */
export function libraryGridPhotoIdsInFlatRange(
  getCell: (index: number) => PhotoSummary | undefined,
  start: number,
  end: number,
): string[] {
  const ids: string[] = [];
  for (let i = start; i <= end; i++) {
    const cell = getCell(i);
    if (cell) ids.push(cell.id);
  }
  return ids;
}

export function libraryGridScopeIdsFromCells(
  cells: Map<number, PhotoSummary>,
): string[] {
  return loadedCellIds(cells, (p) => p.id);
}
