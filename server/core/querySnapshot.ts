import { LruCache } from './lruCache';

/**
 * Query-result snapshot cache. The legacy in-memory query planner populated this cache; the
 * SQLite query path computes pages directly, so the cache is retained only as the shared
 * invalidation hook that scans/edits call when the catalog changes.
 */
const MAX_SNAPSHOT_CACHE_ENTRIES = 64;
const snapshotCache = new LruCache<string, unknown>(MAX_SNAPSHOT_CACHE_ENTRIES);

export function invalidateQuerySnapshots(): void {
  snapshotCache.clear();
}

export function getQuerySnapshotCacheSize(): number {
  return snapshotCache.size;
}
