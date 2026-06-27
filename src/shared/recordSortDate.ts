import type { PhotoMetadata } from './types';

/** Catalog capture date for library sort — must match SQL capture_taken_ms. */
export function recordSortDateMs(
  record: { mtimeMs: number; captureTakenMs?: number | null; metadata?: PhotoMetadata | null },
): number | null {
  if (record.captureTakenMs != null && record.captureTakenMs > 0) {
    return record.captureTakenMs;
  }
  const user = record.metadata?.dateTakenMs;
  if (user !== undefined && user > 0) return user;
  return null;
}

/** Sort/group fallback when capture date unknown — sorts last on newest-first. */
export function recordSortDateMsOrZero(
  record: { mtimeMs: number; captureTakenMs?: number | null; metadata?: PhotoMetadata | null },
): number {
  return recordSortDateMs(record) ?? 0;
}
