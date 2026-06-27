import type { DupeGroup, DupeProgress } from './types';
import type { HashEntry, HashStore, PhotoHashMeta } from './hashStore.types';
import { buildExactDuplicateGroups, SimilarGroupBuilder } from './duplicateGrouping';
import { shouldReportItemProgress } from './progressReporting';

export interface DuplicateScanCandidate extends PhotoHashMeta {
  path?: string;
}

export interface DuplicateScanDeps {
  hashStore: HashStore;
  locationIds: string[];
  includeSimilar: boolean;
  threshold: number;
  onProgress: (p: DupeProgress) => void;
  isCancelled: () => boolean;
  iterateCandidates: () => AsyncIterable<DuplicateScanCandidate> | Iterable<DuplicateScanCandidate>;
  computeHashes: (
    candidate: DuplicateScanCandidate,
    cached: HashEntry,
    needsSha256: boolean,
  ) => Promise<Partial<HashEntry>>;
  concurrency?: number;
  runPool?: <T, R>(
    items: T[],
    concurrency: number,
    fn: (item: T) => Promise<R>,
    options?: {
      isCancelled?: () => boolean;
      onItemDone?: (completed: number, total: number) => void;
    },
  ) => Promise<R[]>;
}

const SCAN_BATCH_UPSERT_SIZE = 100;
const SCAN_FLUSH_INTERVAL = 100;

async function awaitStore<T>(value: T | Promise<T>): Promise<T> {
  return Promise.resolve(value);
}

function photoNeedsHashWork(
  photoId: string,
  kind: string,
  cached: HashEntry,
  needsSha256: Set<string>,
  includeSimilar: boolean,
): boolean {
  if (!cached.sha256 && needsSha256.has(photoId)) return true;
  return includeSimilar && kind !== 'video' && kind !== 'audio' && !cached.dhash;
}

async function collectCandidates(
  iterate: DuplicateScanDeps['iterateCandidates'],
): Promise<DuplicateScanCandidate[]> {
  const result: DuplicateScanCandidate[] = [];
  const iterable = iterate();
  if (Symbol.asyncIterator in Object(iterable)) {
    for await (const item of iterable as AsyncIterable<DuplicateScanCandidate>) {
      result.push(item);
    }
  } else {
    for (const item of iterable as Iterable<DuplicateScanCandidate>) {
      result.push(item);
    }
  }
  return result;
}

function buildNeedsSha256FromCandidates(candidates: DuplicateScanCandidate[]): Set<string> {
  const bySize = new Map<number, string[]>();
  for (const photo of candidates) {
    const list = bySize.get(photo.size) ?? [];
    list.push(photo.photoId);
    bySize.set(photo.size, list);
  }
  const needsSha256 = new Set<string>();
  for (const ids of bySize.values()) {
    if (ids.length > 1) {
      for (const id of ids) needsSha256.add(id);
    }
  }
  return needsSha256;
}

export async function findDuplicateGroups(deps: DuplicateScanDeps): Promise<DupeGroup[]> {
  const {
    hashStore,
    locationIds,
    includeSimilar,
    threshold,
    onProgress,
    isCancelled,
    iterateCandidates,
    computeHashes,
  } = deps;

  const candidates = await collectCandidates(iterateCandidates);
  const total = candidates.length;

  const hashCache =
    (await awaitStore(
      hashStore.loadHashMapForCandidates?.(
        candidates.map((photo) => ({ id: photo.photoId, size: photo.size, mtimeMs: photo.mtimeMs })),
      ) ?? new Map<string, HashEntry>(),
    )) ?? new Map<string, HashEntry>();

  const getCachedHash = (photo: DuplicateScanCandidate): HashEntry =>
    hashCache.get(photo.photoId) ?? {};

  let needsSha256: Set<string>;
  const sqlDupSizes = hashStore.findPhotoIdsWithDuplicateSizes
    ? await awaitStore(hashStore.findPhotoIdsWithDuplicateSizes(locationIds))
    : null;
  if (sqlDupSizes && sqlDupSizes.size > 0) {
    needsSha256 = sqlDupSizes;
    for (const photo of candidates) {
      if (!hashCache.has(photo.photoId)) {
        const mem = buildNeedsSha256FromCandidates([photo]);
        for (const id of mem) needsSha256.add(id);
      }
    }
    const memSizes = buildNeedsSha256FromCandidates(candidates);
    for (const id of memSizes) {
      if (!needsSha256.has(id)) {
        const photo = candidates.find((c) => c.photoId === id);
        if (photo && !hashCache.has(photo.photoId)) needsSha256.add(id);
      }
    }
  } else {
    needsSha256 = buildNeedsSha256FromCandidates(candidates);
  }

  const workItems: DuplicateScanCandidate[] = [];
  for (const photo of candidates) {
    const cached = getCachedHash(photo);
    if (photoNeedsHashWork(photo.photoId, photo.kind, cached, needsSha256, includeSimilar)) {
      workItems.push(photo);
    }
  }
  const workTotal = workItems.length;

  onProgress({ phase: 'hashing', done: 0, total, workDone: 0, workTotal });

  let workDone = 0;
  let hashesSinceFlush = 0;
  const pendingBatch: Array<{ id: string; patch: Partial<HashEntry>; meta: PhotoHashMeta }> = [];

  const flushPendingBatch = async () => {
    if (pendingBatch.length === 0) return;
    if (hashStore.upsertBatch) {
      await awaitStore(hashStore.upsertBatch(pendingBatch, { deferFlush: true }));
    } else {
      for (const entry of pendingBatch) {
        await awaitStore(hashStore.upsert(entry.id, entry.patch, entry.meta, { deferFlush: true }));
      }
    }
    pendingBatch.length = 0;
  };

  const persistPatch = async (photo: DuplicateScanCandidate, patch: Partial<HashEntry>) => {
    if (!patch.sha256 && !patch.dhash) return;
    pendingBatch.push({ id: photo.photoId, patch, meta: photo });
    if (pendingBatch.length >= SCAN_BATCH_UPSERT_SIZE) {
      await flushPendingBatch();
    }
    hashesSinceFlush++;
    if (hashesSinceFlush >= SCAN_FLUSH_INTERVAL) {
      await flushPendingBatch();
      await awaitStore(hashStore.flush());
      hashesSinceFlush = 0;
    }
  };

  const hashOne = async (photo: DuplicateScanCandidate): Promise<void> => {
    const cached = getCachedHash(photo);
    try {
      const patch = await computeHashes(photo, cached, needsSha256.has(photo.photoId));
      if (patch.sha256 || patch.dhash) {
        workDone++;
        if (patch.sha256) cached.sha256 = patch.sha256;
        if (patch.dhash) cached.dhash = patch.dhash;
        hashCache.set(photo.photoId, cached);
        await persistPatch(photo, patch);
      }
    } catch {
      /* unreadable/undecodable file: skip */
    }
  };

  const runPool =
    deps.runPool ??
    (async <T,>(items: T[], _c: number, fn: (item: T) => Promise<void>, options) => {
      let completed = 0;
      for (const item of items) {
        if (options?.isCancelled?.()) break;
        await fn(item);
        completed++;
        options?.onItemDone?.(completed, items.length);
      }
      return [];
    });

  const concurrency = deps.concurrency ?? 4;
  await runPool(workItems, concurrency, hashOne, {
    isCancelled,
    onItemDone: (done, poolTotal) => {
      if (!shouldReportItemProgress(done, poolTotal)) return;
      onProgress({ phase: 'hashing', done: workDone, total, workDone, workTotal });
    },
  });

  await flushPendingBatch();

  if (isCancelled()) {
    await awaitStore(hashStore.flush());
    return [];
  }

  onProgress({ phase: 'hashing', done: total, total, workDone, workTotal });
  await awaitStore(hashStore.flush());

  onProgress({ phase: 'grouping', done: 0, total });

  const bySha = await awaitStore(hashStore.findExactDuplicateGroups(locationIds));
  const { groups, inExactGroup } = buildExactDuplicateGroups(bySha);

  if (includeSimilar) {
    const builder = new SimilarGroupBuilder();
    const forEachDhash = hashStore.forEachDhashRepresentative?.bind(hashStore);
    if (forEachDhash) {
      await awaitStore(
        forEachDhash(locationIds, (row) => {
          if (!Number.isFinite(row.dhashInt)) return;
          builder.add({
            id: row.photoId,
            sha256: row.sha256,
            dhashInt: row.dhashInt,
            kind: row.kind,
          });
        }),
      );
    } else {
      await awaitStore(
        hashStore.forEachInLocations(locationIds, (row) => {
          if (!row.dhash || row.kind === 'video' || row.kind === 'audio') return;
          let dhashInt: number;
          try {
            dhashInt = Number(BigInt(`0x${row.dhash}`));
          } catch {
            return;
          }
          if (!Number.isFinite(dhashInt)) return;
          builder.add({
            id: row.photoId,
            sha256: row.sha256,
            dhashInt,
            kind: row.kind,
          });
        }),
      );
    }

    onProgress({ phase: 'grouping', done: 0, total: builder.size });

    const similarGroups = builder.build(
      bySha,
      inExactGroup,
      threshold,
      (done, repTotal) => onProgress({ phase: 'grouping', done, total: repTotal }),
      isCancelled,
    );

    if (isCancelled()) return [];
    groups.push(...similarGroups);
  }

  onProgress({ phase: 'done', done: total, total });
  return groups;
}
