import { formatDuration } from '../format';
import { effectiveMediaKind } from './mediaKind';
import type { PhotoSummary } from './types';

export function photoDimensions(photo: PhotoSummary): string {
  const kind = effectiveMediaKind(photo);
  if ((kind === 'video' || kind === 'audio') && photo.durationMs !== undefined) {
    return formatDuration(photo.durationMs);
  }
  if (photo.width && photo.height) return `${photo.width} × ${photo.height}`;
  return '—';
}
