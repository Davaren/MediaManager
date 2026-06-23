import type { PhotoSummary } from './types';

/** Stable key for viewer display — changes when media/edits visible in the viewer change. */
export function photoDisplayRevision(photo: PhotoSummary): string {
  return `${photo.mtimeMs ?? ''}:${photo.editUpdatedAt ?? ''}:${photo.hasEdits ? 1 : 0}:${photo.width ?? ''}:${photo.height ?? ''}`;
}
