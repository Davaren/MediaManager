export interface HashEntry {
  sha256?: string;
  dhash?: string;
}

export interface PhotoHashMeta {
  photoId: string;
  locationId: string;
  size: number;
  mtimeMs: number;
  kind: string;
}

export interface PhotoHashRow extends PhotoHashMeta, HashEntry {}

export interface HashUpsertOptions {
  deferFlush?: boolean;
}

export interface HashBatchEntry {
  id: string;
  patch: Partial<HashEntry>;
  meta: PhotoHashMeta;
}

export interface HashStoreReader {
  get(
    id: string,
    meta?: Pick<PhotoHashMeta, 'size' | 'mtimeMs'>,
  ): HashEntry | undefined | Promise<HashEntry | undefined>;
  /** Batch-load hash entries for duplicate scan (avoids N+1 per-photo queries). */
  loadHashMapForCandidates?(
    candidates: Array<{ id: string; size: number; mtimeMs: number }>,
  ): Map<string, HashEntry> | Promise<Map<string, HashEntry>>;
  forEachInLocations(
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): void | Promise<void>;
  /** Stream rows with dHash for similar grouping (avoids loading full table into memory). */
  forEachDhashRepresentative?(
    locationIds: string[],
    cb: (row: PhotoHashRow & { dhashInt: number }) => void,
  ): void | Promise<void>;
  findExactDuplicateGroups(
    locationIds: string[],
  ): Map<string, string[]> | Promise<Map<string, string[]>>;
  forEachDhashBucket(
    bucketKey: string,
    locationIds: string[],
    cb: (row: PhotoHashRow) => void,
  ): void;
  getIdsInDhashBuckets(bucketKeys: string[], locationIds: string[]): string[] | Promise<string[]>;
  findPhotoIdsWithDuplicateSizes?(locationIds: string[]): Set<string> | Promise<Set<string>>;
  findHashWorkItems?(
    locationIds: string[],
    options: { includeSimilar: boolean },
  ): PhotoHashMeta[] | Promise<PhotoHashMeta[]>;
}

export interface HashStore extends HashStoreReader {
  upsert(
    id: string,
    patch: Partial<HashEntry>,
    meta: PhotoHashMeta,
    options?: HashUpsertOptions,
  ): void | Promise<void>;
  upsertBatch?(
    entries: HashBatchEntry[],
    options?: HashUpsertOptions,
  ): void | Promise<void>;
  /** Legacy merge — hash fields only; meta must already exist or be synced separately. */
  set(id: string, entry: Partial<HashEntry>): void;
  syncMeta(meta: PhotoHashMeta): void;
  syncMetaBatch?(metas: PhotoHashMeta[]): void;
  remove(id: string): void;
  rekey(oldId: string, newId: string): void;
  removeByIds(ids: Iterable<string>): void;
  clearHashesForPhoto(id: string): void;
  flush(): void | Promise<void>;
  migrateFromRecords(
    photos: Record<
      string,
      {
        sha256?: string;
        dhash?: string;
        locationId?: string;
        size?: number;
        mtimeMs?: number;
        kind?: string;
      }
    >,
  ): number;
}
