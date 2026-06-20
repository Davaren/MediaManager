import { describe, it, expect, vi } from 'vitest';
import { findDuplicateGroups } from './duplicateScan';
import type { HashStore } from './hashStore.types';

function mockHashStore(overrides: Partial<HashStore> = {}): HashStore {
  const map = new Map<string, { sha256?: string; dhash?: string }>();
  return {
    get: (id) => map.get(id),
    loadHashMapForCandidates: (candidates) => {
      const result = new Map<string, { sha256?: string; dhash?: string }>();
      for (const c of candidates) {
        const entry = map.get(c.id);
        if (entry) result.set(c.id, entry);
      }
      return result;
    },
    upsert: (id, patch) => {
      const prev = map.get(id) ?? {};
      map.set(id, { ...prev, ...patch });
    },
    upsertBatch: (entries) => {
      for (const { id, patch } of entries) {
        const prev = map.get(id) ?? {};
        map.set(id, { ...prev, ...patch });
      }
    },
    flush: () => undefined,
    findExactDuplicateGroups: () => new Map(),
    forEachInLocations: () => undefined,
    forEachDhashBucket: () => undefined,
    getIdsInDhashBuckets: () => [],
    set: () => undefined,
    syncMeta: () => undefined,
    remove: () => undefined,
    rekey: () => undefined,
    removeByIds: () => undefined,
    clearHashesForPhoto: () => undefined,
    migrateFromRecords: () => 0,
    ...overrides,
  };
}

describe('findDuplicateGroups work filtering', () => {
  it('skips computeHashes for photos with warm cache', async () => {
    const computeHashes = vi.fn(async () => ({ sha256: 'new' }));
    const hashStore = mockHashStore({
      get: () => ({ sha256: 'cached-sha', dhash: 'abc0000000000000' }),
      loadHashMapForCandidates: () =>
        new Map([
          [
            'p1',
            { sha256: 'cached-sha', dhash: 'abc0000000000000' },
          ],
        ]),
    });

    await findDuplicateGroups({
      hashStore,
      locationIds: ['loc'],
      includeSimilar: true,
      threshold: 3,
      onProgress: () => undefined,
      isCancelled: () => false,
      iterateCandidates: () => [
        {
          photoId: 'p1',
          locationId: 'loc',
          size: 100,
          mtimeMs: 1,
          kind: 'photo',
        },
      ],
      computeHashes,
      concurrency: 1,
    });

    expect(computeHashes).not.toHaveBeenCalled();
  });

  it('calls computeHashes only for photos missing hashes', async () => {
    const computeHashes = vi.fn(async (_c, cached, needsSha256) => {
      if (needsSha256 && !cached.sha256) return { sha256: 'computed' };
      return {};
    });
    const hashStore = mockHashStore({
      loadHashMapForCandidates: () => new Map(),
    });

    await findDuplicateGroups({
      hashStore,
      locationIds: ['loc'],
      includeSimilar: false,
      threshold: 3,
      onProgress: () => undefined,
      isCancelled: () => false,
      iterateCandidates: () => [
        {
          photoId: 'p1',
          locationId: 'loc',
          size: 100,
          mtimeMs: 1,
          kind: 'photo',
        },
        {
          photoId: 'p2',
          locationId: 'loc',
          size: 100,
          mtimeMs: 1,
          kind: 'photo',
        },
        {
          photoId: 'p3',
          locationId: 'loc',
          size: 200,
          mtimeMs: 1,
          kind: 'photo',
        },
      ],
      computeHashes,
      concurrency: 1,
    });

    expect(computeHashes).toHaveBeenCalledTimes(2);
  });
});
