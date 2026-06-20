import type { PhotoAnalysisSummary } from '../../../src/shared/types';
import { LruCache } from '../lruCache';

const MAX_SUMMARY_CACHE_ENTRIES = 10_000;
const summaryCache = new LruCache<string, PhotoAnalysisSummary>(MAX_SUMMARY_CACHE_ENTRIES);

export function getCachedAiSummary(photoId: string): PhotoAnalysisSummary | undefined {
  return summaryCache.get(photoId);
}

export function setCachedAiSummary(photoId: string, summary: PhotoAnalysisSummary): void {
  summaryCache.set(photoId, summary);
}

export function deleteCachedAiSummary(photoId: string): void {
  summaryCache.delete(photoId);
}

export function invalidateAllAiSummaries(): void {
  summaryCache.clear();
}

export function getAiSummaryCacheSize(): number {
  return summaryCache.size;
}
