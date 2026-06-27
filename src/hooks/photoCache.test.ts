import { QueryClient } from '@tanstack/react-query';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { PhotoSummary, PhotosQueryResult } from '../shared/types';
import {
  applyAiPatchesToCache,
  applySyncDelta,
  fetchPhotosByIds,
  getPhotoFromCache,
  PHOTO_FETCH_BATCH_SIZE,
  photosLookupRootKey,
  photosListQueryKey,
  seedPhotos,
} from '@kernel/photo-cache';

vi.mock('../api', () => ({
  api: {
    queryPhotos: vi.fn(),
  },
}));

import { api } from '../api';

function samplePhoto(id: string, name = `${id}.jpg`): PhotoSummary {
  return {
    id,
    name,
    ext: '.jpg',
    kind: 'photo',
    size: 1024,
    mtimeMs: 1,
    locationId: 'loc-1',
  };
}

describe('photoCache', () => {
  let client: QueryClient;

  beforeEach(() => {
    client = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    vi.mocked(api.queryPhotos).mockReset();
  });

  it('seedPhotos upserts summaries into per-photo cache', () => {
    const photo = samplePhoto('a');
    seedPhotos(client, [photo]);
    expect(getPhotoFromCache(client, 'a')).toEqual(photo);

    const updated = { ...photo, size: 2048 };
    seedPhotos(client, [updated]);
    expect(getPhotoFromCache(client, 'a')?.size).toBe(2048);
  });

  it('applySyncDelta removes photos from list pages and invalidates list queries', () => {
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    const listKey = photosListQueryKey({ locationIds: ['loc-1'] });
    client.setQueryData(listKey, {
      pages: [
        {
          sections: [{ title: '', photos: [samplePhoto('keep'), samplePhoto('gone')] }],
          total: 2,
          hasMore: false,
          offset: 0,
          sectionBoundaries: [],
        },
      ],
      pageParams: [0],
    });

    const changed = applySyncDelta(client, {
      revision: 2,
      added: [],
      updated: [],
      removed: ['gone'],
    });

    expect(changed).toBe(true);
    const listData = client.getQueryData<{ pages: PhotosQueryResult[] }>(listKey);
    expect(listData?.pages[0]?.sections[0]?.photos.map((p) => p.id)).toEqual(['keep']);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['photos', 'list'] });
  });

  it('applySyncDelta adds, updates, removes, and invalidates list queries', () => {
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    seedPhotos(client, [samplePhoto('keep')]);
    client.setQueryData<Map<string, PhotoSummary>>(
      [...photosLookupRootKey, 'keep'],
      new Map([['keep', samplePhoto('keep')], ['gone', samplePhoto('gone')]]),
    );

    const changed = applySyncDelta(client, {
      revision: 2,
      added: [samplePhoto('new')],
      updated: [samplePhoto('keep', 'renamed.jpg')],
      removed: ['gone'],
    });

    expect(changed).toBe(true);
    expect(getPhotoFromCache(client, 'new')).toBeDefined();
    expect(getPhotoFromCache(client, 'gone')).toBeUndefined();
    expect(getPhotoFromCache(client, 'keep')?.name).toBe('renamed.jpg');
    const lookup = client.getQueryData<Map<string, PhotoSummary>>([...photosLookupRootKey, 'keep']);
    expect(lookup?.get('keep')?.name).toBe('renamed.jpg');
    expect(lookup?.has('gone')).toBe(false);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['photos', 'list'] });
  });

  it('applySyncDelta clears all photo caches when resetCache is set', () => {
    seedPhotos(client, [samplePhoto('a'), samplePhoto('b')]);
    const changed = applySyncDelta(client, {
      revision: 5,
      added: [],
      updated: [],
      removed: [],
      resetCache: true,
    });

    expect(changed).toBe(true);
    expect(getPhotoFromCache(client, 'a')).toBeUndefined();
    expect(getPhotoFromCache(client, 'b')).toBeUndefined();
  });

  it('applySyncDelta returns false when delta is empty', () => {
    const invalidateSpy = vi.spyOn(client, 'invalidateQueries');
    expect(
      applySyncDelta(client, { revision: 1, added: [], updated: [], removed: [] }),
    ).toBe(false);
    expect(invalidateSpy).not.toHaveBeenCalled();
  });

  it('applyAiPatchesToCache merges analysis into existing entries', () => {
    seedPhotos(client, [samplePhoto('a')]);
    client.setQueryData<Map<string, PhotoSummary>>(
      [...photosLookupRootKey, 'a'],
      new Map([['a', samplePhoto('a')]]),
    );
    const changed = applyAiPatchesToCache(client, [
      {
        ...samplePhoto('a'),
        analysis: {
          sceneTags: ['outdoor'],
          faceCount: 1,
          personNames: [],
          status: 'done',
        },
      },
    ]);
    expect(changed).toBe(true);
    expect(getPhotoFromCache(client, 'a')?.analysis?.sceneTags).toEqual(['outdoor']);
    expect(
      client
        .getQueryData<Map<string, PhotoSummary>>([...photosLookupRootKey, 'a'])
        ?.get('a')
        ?.analysis?.sceneTags,
    ).toEqual(['outdoor']);
  });

  it('fetchPhotosByIds returns cached photos and batches missing ids', async () => {
    seedPhotos(client, [samplePhoto('cached')]);
    const missing = Array.from({ length: PHOTO_FETCH_BATCH_SIZE + 5 }, (_, i) => `id-${i}`);
    const firstBatch = missing.slice(0, PHOTO_FETCH_BATCH_SIZE).map((id) => samplePhoto(id));
    const secondBatch = missing.slice(PHOTO_FETCH_BATCH_SIZE).map((id) => samplePhoto(id));

    vi.mocked(api.queryPhotos)
      .mockResolvedValueOnce({
        sections: [{ title: '', photos: firstBatch }],
        total: firstBatch.length,
        hasMore: false,
        offset: 0,
        sectionBoundaries: [],
      })
      .mockResolvedValueOnce({
        sections: [{ title: '', photos: secondBatch }],
        total: secondBatch.length,
        hasMore: false,
        offset: 0,
        sectionBoundaries: [],
      });

    const result = await fetchPhotosByIds(client, ['cached', ...missing]);
    expect(result.get('cached')?.id).toBe('cached');
    expect(result.size).toBe(1 + missing.length);
    expect(api.queryPhotos).toHaveBeenCalledTimes(2);
    expect(api.queryPhotos).toHaveBeenNthCalledWith(1, {
      photoIds: missing.slice(0, PHOTO_FETCH_BATCH_SIZE),
      groupBy: 'none',
    });
  });

  it('photosListQueryKey strips paging fields', () => {
    const key = photosListQueryKey({
      locationIds: ['loc-1'],
      limit: 50,
      offset: 100,
    });
    expect(key[0]).toBe('photos');
    expect(key[1]).toBe('list');
    expect(key[2]).toBe(JSON.stringify({ locationIds: ['loc-1'] }));
  });
});
