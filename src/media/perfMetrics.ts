/** Dev-only performance counters for windowed library loading. */
export const perfMetrics = {
  windowFetches: 0,
  snapshotBuildMs: 0,
  thumbCacheHits: 0,
  thumbCacheMisses: 0,
};

export function recordWindowFetch(): void {
  if (import.meta.env.DEV) perfMetrics.windowFetches++;
}

export function recordSnapshotBuildMs(ms: number): void {
  if (import.meta.env.DEV) perfMetrics.snapshotBuildMs = ms;
}
