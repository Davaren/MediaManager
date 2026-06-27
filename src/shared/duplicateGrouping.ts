import type { DupeGroup } from './types';
import {
  adjacentBucketKeys,
  dhashBucketKeyFromHex,
  dhashBucketKeyFromInt,
  dhashIntToHex,
  hammingDistanceHex,
  hammingDistanceInt,
} from './dhashCodec';

export interface HashedPhotoRef {
  id: string;
  sha256?: string;
  dhash?: string;
  dhashInt?: number;
  kind: string;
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

export function buildExactDuplicateGroups(bySha: Map<string, string[]>): {
  groups: DupeGroup[];
  inExactGroup: Set<string>;
} {
  const groups: DupeGroup[] = [];
  const inExactGroup = new Set<string>();
  for (const [sha, ids] of bySha) {
    if (ids.length > 1) {
      groups.push({ id: `exact-${sha.slice(0, 12)}`, type: 'exact', photoIds: ids });
      for (const id of ids) inExactGroup.add(id);
    }
  }
  return { groups, inExactGroup };
}

function repDhashInt(rep: HashedPhotoRef): number {
  if (rep.dhashInt != null) return rep.dhashInt;
  if (rep.dhash) return Number(BigInt(`0x${rep.dhash}`));
  throw new Error('HashedPhotoRef missing dhash');
}

function repBucketKey(rep: HashedPhotoRef): string {
  if (rep.dhashInt != null) return dhashBucketKeyFromInt(rep.dhashInt);
  return dhashBucketKeyFromHex(rep.dhash!);
}

function repHamming(a: HashedPhotoRef, b: HashedPhotoRef): number {
  if (a.dhashInt != null && b.dhashInt != null) return hammingDistanceInt(a.dhashInt, b.dhashInt);
  return hammingDistanceHex(a.dhash!, b.dhash!);
}

export function buildSimilarDuplicateGroups(
  representatives: HashedPhotoRef[],
  bySha: Map<string, string[]>,
  inExactGroup: Set<string>,
  threshold: number,
  onProgress?: (done: number, total: number) => void,
  isCancelled?: () => boolean,
): DupeGroup[] {
  const seenSha = new Set<string>();
  const reps: HashedPhotoRef[] = [];
  for (const p of representatives) {
    if (p.dhashInt == null && !p.dhash) continue;
    if (p.dhashInt != null && !Number.isFinite(p.dhashInt)) continue;
    if (p.sha256 && inExactGroup.has(p.id)) {
      if (seenSha.has(p.sha256)) continue;
      seenSha.add(p.sha256);
    }
    reps.push(p);
  }

  const bucketMap = new Map<string, number[]>();
  for (let i = 0; i < reps.length; i++) {
    const key = repBucketKey(reps[i]);
    const list = bucketMap.get(key) ?? [];
    list.push(i);
    bucketMap.set(key, list);
  }

  const uf = new UnionFind(reps.length);
  for (let i = 0; i < reps.length; i++) {
    if (isCancelled?.()) return [];
    if (onProgress && (i % 250 === 0 || i === reps.length - 1)) {
      onProgress(i, reps.length);
    }
    const keys = adjacentBucketKeys(repBucketKey(reps[i]));
    const compared = new Set<number>();
    for (const key of keys) {
      const bucket = bucketMap.get(key);
      if (!bucket) continue;
      for (const j of bucket) {
        if (j <= i || compared.has(j)) continue;
        compared.add(j);
        if (repHamming(reps[i], reps[j]) <= threshold) {
          uf.union(i, j);
        }
      }
    }
  }

  const clusters = new Map<number, HashedPhotoRef[]>();
  for (let i = 0; i < reps.length; i++) {
    const root = uf.find(i);
    const list = clusters.get(root) ?? [];
    list.push(reps[i]);
    clusters.set(root, list);
  }

  const groups: DupeGroup[] = [];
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
  return groups;
}

/** Incrementally collect dHash representatives without holding full PhotoHashRow arrays. */
export class SimilarGroupBuilder {
  private readonly raw: HashedPhotoRef[] = [];

  add(row: { id: string; sha256?: string; dhashInt: number; kind: string }): void {
    this.raw.push({
      id: row.id,
      sha256: row.sha256,
      dhashInt: row.dhashInt,
      kind: row.kind,
    });
  }

  get size(): number {
    return this.raw.length;
  }

  build(
    bySha: Map<string, string[]>,
    inExactGroup: Set<string>,
    threshold: number,
    onProgress?: (done: number, total: number) => void,
    isCancelled?: () => boolean,
  ): DupeGroup[] {
    return buildSimilarDuplicateGroups(
      this.raw,
      bySha,
      inExactGroup,
      threshold,
      onProgress,
      isCancelled,
    );
  }
}

export { hammingDistanceHex as hammingDistance, dhashIntToHex };
