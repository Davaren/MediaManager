import { effectiveMediaKind } from './mediaKind';
import { isRepairablePhoto } from './imageRepair';
import type { PhotoSummary } from './types';

export function resolveContextMenuScopedIds(
  photoId: string,
  selectedIds?: Set<string>,
): string[] {
  if (selectedIds && selectedIds.size > 0 && selectedIds.has(photoId)) {
    return [...selectedIds];
  }
  return [photoId];
}

export function filterBackupIds(
  scopedIds: string[],
  getPhoto: (id: string) => PhotoSummary | undefined,
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean,
): string[] {
  return scopedIds.filter((id) => {
    const photo = getPhoto(id);
    if (!photo) return false;
    return isDownloadablePhoto ? isDownloadablePhoto(photo) : !!photo.fromBackup;
  });
}

export function filterAnalyzableIds(
  scopedIds: string[],
  getPhoto: (id: string) => PhotoSummary | undefined,
): string[] {
  return scopedIds.filter((id) => {
    const photo = getPhoto(id);
    return photo != null && effectiveMediaKind(photo) === 'photo';
  });
}

export function filterStraightenableIds(
  scopedIds: string[],
  getPhoto: (id: string) => PhotoSummary | undefined,
): string[] {
  return scopedIds.filter((id) => {
    const photo = getPhoto(id);
    return photo != null && isRepairablePhoto(photo);
  });
}

export function filterDeletableIds(
  scopedIds: string[],
  getPhoto: (id: string) => PhotoSummary | undefined,
  isDeletablePhoto?: (photo: PhotoSummary) => boolean,
): string[] {
  return scopedIds.filter((id) => {
    const photo = getPhoto(id);
    if (!photo) return false;
    return isDeletablePhoto ? isDeletablePhoto(photo) : true;
  });
}

export function isCopyOnlyScope(
  scopedIds: string[],
  getPhoto: (id: string) => PhotoSummary | undefined,
  isDeletablePhoto?: (photo: PhotoSummary) => boolean,
): boolean {
  if (scopedIds.length === 0) return false;
  return scopedIds.every((id) => {
    const photo = getPhoto(id);
    return !!photo && (isDeletablePhoto ? !isDeletablePhoto(photo) : false);
  });
}

export interface PreviewContextMenuScope {
  selectedIds?: Set<string>;
  getPhoto?: (id: string) => PhotoSummary | undefined;
  onSlideshow?: (photoIds: string[], startId: string) => void;
  onAiAnalyzeSelection?: (photoIds: string[]) => void;
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean;
  isDeletablePhoto?: (photo: PhotoSummary) => boolean;
}
