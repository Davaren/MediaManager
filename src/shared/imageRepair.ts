import type { PhotoSummary } from './types';

export const REPAIRABLE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.tif',
  '.tiff',
  '.avif',
]);

export function isRepairablePhoto(photo: PhotoSummary): boolean {
  return (
    photo.kind === 'photo' &&
    !photo.fromBackup &&
    REPAIRABLE_EXTENSIONS.has(photo.ext.toLowerCase())
  );
}
