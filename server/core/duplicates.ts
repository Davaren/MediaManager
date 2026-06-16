import * as crypto from 'crypto';
import * as fs from 'fs';
import type { DupeGroup, DupeProgress, FindSimilarOptions } from '../../src/shared/types';
import { DEFAULT_SIMILAR_THRESHOLD } from '../../src/shared/types';
import type { PhotoIndex } from './store';
import { getHeicDisplayPath, isHeicPath } from './heic';
import { bmpToTempPng, isBmpPath } from './bmp';
import { ioSemaphore, decodeSemaphore } from './semaphore';
import { runPool } from './workPool';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { applySemaphoreLimits } from './semaphore';
import { resetDhashWorkerPool } from './dhashWorkerRunner';
import { computeDhashInWorker } from './dhashWorkerRunner';

function sha256File(filePath: string): Promise<string> {
  return ioSemaphore.acquire(
    () =>
      new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha256');
        fs.createReadStream(filePath)
          .on('data', (chunk) => hash.update(chunk))
          .on('end', () => resolve(hash.digest('hex')))
          .on('error', reject);
      }),
  );
}

async function dhashFile(filePath: string, id?: string, sourcePath?: string): Promise<string> {
  let input = filePath;
  let bmpTemp: string | null = null;
  if (isHeicPath(filePath) && id) {
    input = await getHeicDisplayPath(id, sourcePath ?? filePath);
  } else if (isBmpPath(filePath) && id) {
    bmpTemp = await bmpToTempPng(filePath, id);
    input = bmpTemp;
  }

  try {
    return await decodeSemaphore.acquire(async () => computeDhashInWorker(input));
  } finally {
    if (bmpTemp) {
      try {
        fs.unlinkSync(bmpTemp);
      } catch {}
    }
  }
}

function hammingDistance(a: string, b: string): number {
  let x = BigInt(`0x${a}`) ^ BigInt(`0x${b}`);
  let count = 0;
  while (x !== 0n) {
    x &= x - 1n;
    count++;
  }
  return count;
}

function dhashBucketKey(dhash: string): string {
  return dhash.slice(0, 3);
}

function adjacentBucketKeys(key: string): string[] {
  const val = parseInt(key, 16);
  const keys = new Set<string>([key]);
  for (let delta = -1; delta <= 1; delta++) {
    const next = (val + delta) & 0xfff;
    keys.add(next.toString(16).padStart(3, '0'));
  }
  return [...keys];
}

class UnionFind {
  private parent: number[];

  constructor(n: number) {
    this.parent = Array.from({ length: n }, (_, i) => i);
  }

  find(i: number): number {
    while (this.parent[i] !== i) {
      this.parent[i] = this.parent[this.parent[i]];
      i = this.parent[i];
    }
    return i;
  }

  union(a: number, b: number): void {
    this.parent[this.find(a)] = this.find(b);
  }
}

interface HashedPhoto {
  id: string;
  sha256?: string;
  dhash?: string;
  kind: string;
}

const HASH_FLUSH_INTERVAL = 25;

function photoNeedsHashWork(
  photoId: string,
  kind: string,
  cached: { sha256?: string; dhash?: string },
  needsSha256: Set<string>,
  includeSimilar: boolean,
): boolean {
  if (!cached.sha256 && needsSha256.has(photoId)) return true;
  return includeSimilar && kind !== 'video' && !cached.dhash;
}

export async function findDuplicates(
  photos: { id: string; path: string; size: number; mtimeMs: number; kind: string }[],
  index: PhotoIndex,
  includeSimilar: boolean,
  threshold: number,
  onProgress: (p: DupeProgress) => void,
  isCancelled: () => boolean,
): Promise<DupeGroup[]> {
  const hashStore = index.hashStore;
  let done = 0;
  let workDone = 0;
  const total = photos.length;
  const hashed: HashedPhoto[] = [];
  let hashesSinceFlush = 0;

  // Size bucketing: only SHA-256 files that share a size with at least one other.
  const bySize = new Map<number, typeof photos>();
  for (const photo of photos) {
    const list = bySize.get(photo.size) ?? [];
    list.push(photo);
    bySize.set(photo.size, list);
  }
  const needsSha256 = new Set<string>();
  for (const list of bySize.values()) {
    if (list.length > 1) {
      for (const p of list) needsSha256.add(p.id);
    }
  }

  let workTotal = 0;
  for (const photo of photos) {
    const record = index.get(photo.id) ?? photo;
    const cached = hashStore.get(photo.id) ?? {};
    if (photoNeedsHashWork(photo.id, record.kind, cached, needsSha256, includeSimilar)) {
      workTotal++;
    }
  }

  onProgress({ phase: 'hashing', done: 0, total, workDone: 0, workTotal });

  const limits = getPerformanceLimits();
  applySemaphoreLimits(limits);
  resetDhashWorkerPool();

  const persistHash = (id: string, entry: { sha256?: string; dhash?: string }) => {
    hashStore.set(id, entry);
    hashesSinceFlush++;
    if (hashesSinceFlush >= HASH_FLUSH_INTERVAL) {
      hashStore.flush();
      hashesSinceFlush = 0;
    }
  };

  const hashResults = await runPool(
    photos,
    limits.dupeConcurrency,
    async (photo) => {
      const record = index.get(photo.id) ?? photo;
      const cached = hashStore.get(photo.id) ?? {};
      const entry: { sha256?: string; dhash?: string } = { ...cached };
      let didHashWork = false;
      try {
        if (!entry.sha256 && needsSha256.has(photo.id)) {
          entry.sha256 = await sha256File(record.path);
          didHashWork = true;
        }
        if (includeSimilar && record.kind !== 'video' && !entry.dhash) {
          entry.dhash = await dhashFile(record.path, photo.id, record.path);
          didHashWork = true;
        }
      } catch {
        /* unreadable/undecodable file: skip it */
      }
      if (didHashWork && (entry.sha256 || entry.dhash)) {
        workDone++;
      }
      return {
        id: photo.id,
        sha256: entry.sha256,
        dhash: entry.dhash,
        kind: record.kind,
        entry,
        didHashWork,
      };
    },
    {
      isCancelled,
      onItemDone: (completed, poolTotal) => {
        done = completed;
        onProgress({ phase: 'hashing', done, total: poolTotal, workDone, workTotal });
      },
    },
  );

  if (isCancelled()) {
    hashStore.flush();
    return [];
  }

  for (const result of hashResults) {
    if (result.didHashWork && (result.entry.sha256 || result.entry.dhash)) {
      persistHash(result.id, result.entry);
    }
    hashed.push({
      id: result.id,
      sha256: result.sha256,
      dhash: result.dhash,
      kind: result.kind,
    });
  }
  done = photos.length;
  onProgress({ phase: 'hashing', done, total, workDone, workTotal });
  hashStore.flush();

  onProgress({ phase: 'grouping', done: 0, total: hashed.length });

  const bySha = new Map<string, string[]>();
  for (const p of hashed) {
    if (!p.sha256) continue;
    const list = bySha.get(p.sha256) ?? [];
    list.push(p.id);
    bySha.set(p.sha256, list);
  }

  const groups: DupeGroup[] = [];
  const inExactGroup = new Set<string>();
  for (const [sha, ids] of bySha) {
    if (ids.length > 1) {
      groups.push({ id: `exact-${sha.slice(0, 12)}`, type: 'exact', photoIds: ids });
      for (const id of ids) inExactGroup.add(id);
    }
  }

  if (includeSimilar) {
    const candidates = hashed.filter((p) => p.dhash);
    const representatives: HashedPhoto[] = [];
    const seenSha = new Set<string>();
    for (const p of candidates) {
      if (p.sha256 && inExactGroup.has(p.id)) {
        if (seenSha.has(p.sha256)) continue;
        seenSha.add(p.sha256);
      }
      representatives.push(p);
    }

    const bucketMap = new Map<string, number[]>();
    for (let i = 0; i < representatives.length; i++) {
      const key = dhashBucketKey(representatives[i].dhash!);
      const list = bucketMap.get(key) ?? [];
      list.push(i);
      bucketMap.set(key, list);
    }

    const uf = new UnionFind(representatives.length);
    for (let i = 0; i < representatives.length; i++) {
      if (isCancelled()) return [];
      if (i % 250 === 0 || i === representatives.length - 1) {
        onProgress({ phase: 'grouping', done: i, total: representatives.length });
      }
      const keys = adjacentBucketKeys(dhashBucketKey(representatives[i].dhash!));
      const compared = new Set<number>();
      for (const key of keys) {
        const bucket = bucketMap.get(key);
        if (!bucket) continue;
        for (const j of bucket) {
          if (j <= i || compared.has(j)) continue;
          compared.add(j);
          if (
            hammingDistance(representatives[i].dhash!, representatives[j].dhash!) <= threshold
          ) {
            uf.union(i, j);
          }
        }
      }
    }

    const clusters = new Map<number, HashedPhoto[]>();
    for (let i = 0; i < representatives.length; i++) {
      const root = uf.find(i);
      const list = clusters.get(root) ?? [];
      list.push(representatives[i]);
      clusters.set(root, list);
    }

    for (const list of clusters.values()) {
      if (list.length < 2) continue;
      const expanded: string[] = [];
      for (const p of list) {
        if (p.sha256 && bySha.get(p.sha256) && bySha.get(p.sha256)!.length > 1) {
          expanded.push(...bySha.get(p.sha256)!);
        } else {
          expanded.push(p.id);
        }
      }
      const uniqueIds = [...new Set(expanded)];
      const shaSet = new Set(list.map((p) => p.sha256).filter(Boolean));
      if (shaSet.size === 1 && uniqueIds.length === bySha.get(list[0].sha256!)?.length) continue;
      groups.push({
        id: `similar-${uniqueIds[0].slice(0, 12)}`,
        type: 'similar',
        photoIds: uniqueIds,
      });
    }
  }

  onProgress({ phase: 'done', done: hashed.length, total: hashed.length });
  return groups;
}

async function ensureDhash(
  record: { id: string; path: string; kind: string },
  index: PhotoIndex,
): Promise<string | null> {
  if (record.kind === 'video' || record.kind === 'audio') return null;
  const hashStore = index.hashStore;
  const cached = hashStore.get(record.id);
  if (cached?.dhash) return cached.dhash;
  try {
    const dhash = await dhashFile(record.path, record.id, record.path);
    hashStore.set(record.id, { ...cached, dhash });
    return dhash;
  } catch {
    return null;
  }
}

export async function findSimilarPhotos(
  photoId: string,
  candidateIds: string[],
  index: PhotoIndex,
  options: FindSimilarOptions = {},
): Promise<{ anchorId: string; matches: { id: string; distance: number }[] }> {
  const threshold = options.threshold ?? DEFAULT_SIMILAR_THRESHOLD;
  const excludeExact = options.excludeExact ?? true;
  const hashStore = index.hashStore;

  const anchorRaw = index.get(photoId);
  if (!anchorRaw) throw new Error('Photo not found');
  if (anchorRaw.kind === 'video' || anchorRaw.kind === 'audio') {
    return { anchorId: photoId, matches: [] };
  }

  const anchorDhash = await ensureDhash(anchorRaw, index);
  if (!anchorDhash) {
    return { anchorId: photoId, matches: [] };
  }

  const anchorHashes = hashStore.get(photoId);
  const matches: { id: string; distance: number }[] = [];
  let hashed = 0;

  for (const candidateId of candidateIds) {
    if (candidateId === photoId) continue;
    const candidate = index.get(candidateId);
    if (!candidate || candidate.kind === 'video' || candidate.kind === 'audio') continue;

    const candidateHashes = hashStore.get(candidateId);
    if (
      excludeExact &&
      anchorHashes?.sha256 &&
      candidateHashes?.sha256 &&
      anchorHashes.sha256 === candidateHashes.sha256
    ) {
      continue;
    }

    const dhash = await ensureDhash(candidate, index);
    if (!dhash) continue;

    const distance = hammingDistance(anchorDhash, dhash);
    if (distance <= threshold) {
      matches.push({ id: candidateId, distance });
    }
    hashed++;
    if (hashed % 25 === 0) {
      hashStore.flush();
    }
  }

  hashStore.flush();
  matches.sort((a, b) => {
    const ca = index.get(a.id);
    const cb = index.get(b.id);
    return a.distance - b.distance || (ca?.name ?? '').localeCompare(cb?.name ?? '');
  });
  return { anchorId: photoId, matches };
}
