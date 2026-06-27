import type { QueryClient } from '@tanstack/react-query';
import { api } from '../../api';
import type {
  PhotoSection,
  PhotoSummary,
  PhotosQueryOptions,
  PhotosQueryResult,
  PhotosSyncResult,
} from '../../shared/types';

export const PHOTO_FETCH_BATCH_SIZE = 200;

export const photosRootKey = ['photos'] as const;
/** Legacy React Query infinite-list pages (lookup panels, etc.). Windowed library grids use PatchablePagedStore instead. */
export const photosListRootKey = ['photos', 'list'] as const;
export const photosLookupRootKey = ['photos', 'lookup'] as const;

export function photoQueryKey(id: string): readonly ['photo', string] {
  return ['photo', id];
}

export function photosListQueryKey(
  options: PhotosQueryOptions,
): readonly ['photos', 'list', string] {
  const rest = { ...options };
  delete rest.limit;
  delete rest.offset;
  return ['photos', 'list', JSON.stringify(rest)];
}

export function getPhotoFromCache(
  client: QueryClient,
  id: string,
): PhotoSummary | undefined {
  return client.getQueryData<PhotoSummary>(photoQueryKey(id));
}

export function seedPhotos(client: QueryClient, photos: PhotoSummary[]): void {
  for (const photo of photos) {
    client.setQueryData(photoQueryKey(photo.id), photo);
  }
}

/** Default gc for batched photo lookup queries — sparse-window eviction is primary. */
export const PHOTO_QUERY_GC_TIME_MS = 5 * 60_000;

export function evictPhotos(client: QueryClient, ids: string[]): void {
  for (const id of ids) {
    client.removeQueries({ queryKey: photoQueryKey(id) });
  }
}

/** Drop cached photo records and list/lookup queries without touching settings or other data. */
export function clearPhotoQueryCache(client: QueryClient): void {
  client.removeQueries({ queryKey: photosRootKey });
  client.removeQueries({ queryKey: ['photo'] });
}

export function applySyncDelta(client: QueryClient, delta: PhotosSyncResult): boolean {
  if (delta.resetCache) {
    client.removeQueries({ queryKey: photosRootKey });
    client.removeQueries({ queryKey: ['photo'] });
    return true;
  }
  if (delta.removed.length === 0 && delta.updated.length === 0 && delta.added.length === 0) {
    return false;
  }
  const patches = [...delta.updated, ...delta.added];
  for (const id of delta.removed) {
    client.removeQueries({ queryKey: photoQueryKey(id) });
  }
  for (const photo of delta.updated) {
    client.setQueryData(photoQueryKey(photo.id), photo);
  }
  for (const photo of delta.added) {
    client.setQueryData(photoQueryKey(photo.id), photo);
  }
  applyPhotoUpdatesToLookupQueries(client, patches, delta.removed);
  applyPhotoUpdatesToListPages(client, patches);
  applyPhotoRemovalsToListPages(client, delta.removed);
  if (delta.added.length > 0 || delta.removed.length > 0) {
    void client.invalidateQueries({ queryKey: photosListRootKey });
  }
  return true;
}

function applyPhotoUpdatesToLookupQueries(
  client: QueryClient,
  patches: PhotoSummary[],
  removedIds: string[],
): void {
  if (patches.length === 0 && removedIds.length === 0) return;
  const byId = new Map(patches.map((p) => [p.id, p]));
  const removed = new Set(removedIds);
  const lookupQueries = client.getQueriesData<Map<string, PhotoSummary>>({
    queryKey: photosLookupRootKey,
  });

  for (const [key, data] of lookupQueries) {
    if (!(data instanceof Map)) continue;
    let changed = false;
    const next = new Map(data);
    for (const id of removed) {
      if (!next.delete(id)) continue;
      changed = true;
    }
    for (const [id, patch] of byId) {
      if (!next.has(id)) continue;
      next.set(id, patch);
      changed = true;
    }
    if (changed) {
      client.setQueryData(key, next);
    }
  }
}

function applyPhotoUpdatesToListPages(client: QueryClient, patches: PhotoSummary[]): void {
  if (patches.length === 0) return;
  const byId = new Map(patches.map((p) => [p.id, p]));
  const patchIds = new Set(patches.map((p) => p.id));

  const listQueries = client.getQueriesData<{ pages: PhotosQueryResult[] }>({
    queryKey: photosListRootKey,
  });

  for (const [key, data] of listQueries) {
    if (!data?.pages) continue;
    let changed = false;
    const pages = data.pages.map((page) => {
      let pageChanged = false;
      const sections = page.sections.map((section) => {
        if (!section.photos.some((photo) => patchIds.has(photo.id))) return section;
        pageChanged = true;
        return {
          ...section,
          photos: section.photos.map((photo) => {
            const patch = byId.get(photo.id);
            return patch ? { ...photo, ...patch } : photo;
          }),
        };
      });
      if (pageChanged) changed = true;
      return pageChanged ? { ...page, sections } : page;
    });
    if (changed) {
      client.setQueryData(key, { ...data, pages });
    }
  }
}

function applyPhotoRemovalsToListPages(client: QueryClient, removedIds: string[]): void {
  if (removedIds.length === 0) return;
  const removed = new Set(removedIds);

  const listQueries = client.getQueriesData<{ pages: PhotosQueryResult[] }>({
    queryKey: photosListRootKey,
  });

  for (const [key, data] of listQueries) {
    if (!data?.pages) continue;
    let changed = false;
    const pages = data.pages.map((page) => {
      let pageChanged = false;
      const sections = page.sections
        .map((section) => {
          const photos = section.photos.filter((photo) => !removed.has(photo.id));
          if (photos.length === section.photos.length) return section;
          pageChanged = true;
          return { ...section, photos };
        })
        .filter((section) => section.photos.length > 0);
      if (pageChanged) changed = true;
      return pageChanged ? { ...page, sections } : page;
    });
    if (changed) {
      client.setQueryData(key, { ...data, pages });
    }
  }
}

export function applyAiPatchesToCache(client: QueryClient, patches: PhotoSummary[]): boolean {
  if (patches.length === 0) return false;
  for (const patch of patches) {
    const existing = client.getQueryData<PhotoSummary>(photoQueryKey(patch.id));
    if (existing) {
      client.setQueryData(photoQueryKey(patch.id), { ...existing, analysis: patch.analysis });
    } else {
      client.setQueryData(photoQueryKey(patch.id), patch);
    }
  }
  applyAiUpdatesToLookupQueries(client, patches);
  return true;
}

function applyAiUpdatesToLookupQueries(client: QueryClient, patches: PhotoSummary[]): void {
  if (patches.length === 0) return;
  const byId = new Map(patches.map((p) => [p.id, p]));
  const lookupQueries = client.getQueriesData<Map<string, PhotoSummary>>({
    queryKey: photosLookupRootKey,
  });

  for (const [key, data] of lookupQueries) {
    if (!(data instanceof Map)) continue;
    let changed = false;
    const next = new Map(data);
    for (const [id, patch] of byId) {
      const existing = next.get(id);
      if (!existing) continue;
      next.set(id, { ...existing, analysis: patch.analysis });
      changed = true;
    }
    if (changed) {
      client.setQueryData(key, next);
    }
  }
}

export function applyAiToListPages(
  client: QueryClient,
  patches: PhotoSummary[],
): void {
  if (patches.length === 0) return;
  const byId = new Map(patches.map((p) => [p.id, p]));
  const patchIds = new Set(patches.map((p) => p.id));

  const listQueries = client.getQueriesData<{ pages: PhotosQueryResult[] }>({
    queryKey: photosListRootKey,
  });

  for (const [key, data] of listQueries) {
    if (!data?.pages) continue;
    let changed = false;
    const pages = data.pages.map((page) => {
      let pageChanged = false;
      const sections = page.sections.map((section) => {
        if (!section.photos.some((photo) => patchIds.has(photo.id))) return section;
        pageChanged = true;
        return {
          ...section,
          photos: section.photos.map((photo) => {
            const patch = byId.get(photo.id);
            return patch ? { ...photo, analysis: patch.analysis } : photo;
          }),
        };
      });
      if (pageChanged) changed = true;
      return pageChanged ? { ...page, sections } : page;
    });
    if (changed) {
      client.setQueryData(key, { ...data, pages });
    }
  }
}

function chunkIds(ids: string[], size: number): string[][] {
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += size) {
    chunks.push(ids.slice(i, i + size));
  }
  return chunks;
}

export async function fetchPhotosByIds(
  client: QueryClient,
  ids: string[],
): Promise<Map<string, PhotoSummary>> {
  const unique = [...new Set(ids)];
  const result = new Map<string, PhotoSummary>();

  for (const id of unique) {
    const cached = getPhotoFromCache(client, id);
    if (cached) result.set(id, cached);
  }

  const missing = unique.filter((id) => !result.has(id));
  if (missing.length === 0) return result;

  for (const batch of chunkIds(missing, PHOTO_FETCH_BATCH_SIZE)) {
    const response = await api.queryPhotos({ photoIds: batch, groupBy: 'none' });
    const photos = response.sections.flatMap((section: PhotoSection) => section.photos);
    seedPhotos(client, photos);
    for (const photo of photos) result.set(photo.id, photo);
  }

  return result;
}

export function photosMapFromCache(
  client: QueryClient,
  ids: string[],
): Map<string, PhotoSummary> {
  const map = new Map<string, PhotoSummary>();
  for (const id of ids) {
    const photo = getPhotoFromCache(client, id);
    if (photo) map.set(id, photo);
  }
  return map;
}
