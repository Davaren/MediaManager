import type { PhotoMetadata } from './types';
import { resolveDateTakenMs } from './photoDate';

/** Effective capture date for library sort — must match group-by titles. */
export function recordSortDateMs(
  record: { id: string; mtimeMs: number; birthtimeMs?: number },
  metadata: PhotoMetadata | null | undefined,
  indexedDateMs?: number,
  preferIndexedDate = true,
): number {
  if (preferIndexedDate && indexedDateMs !== undefined) return indexedDateMs;
  return resolveDateTakenMs(record, metadata);
}
