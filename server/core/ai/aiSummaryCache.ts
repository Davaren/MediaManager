import type { PhotoAnalysisSummary } from '../../../src/shared/types';

const summaryCache = new Map<string, PhotoAnalysisSummary>();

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
