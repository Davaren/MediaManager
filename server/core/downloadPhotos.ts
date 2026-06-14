import * as fs from 'fs';
import * as path from 'path';
import type { PhotoRecord, ManagedLocation } from '../../src/shared/types';
import { isBackupLocation } from './backups/detect';
import { resolvePhotoDiskPath } from './backups/resolve';
import { renderPath } from './edits';

export interface DownloadPhotosResult {
  saved: string[];
  failed: { id: string; error: string }[];
}

function sanitizeFileName(name: string): string {
  return name.replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'photo';
}

function uniqueDestPath(destDir: string, fileName: string): string {
  const safe = sanitizeFileName(fileName);
  let candidate = path.join(destDir, safe);
  if (!fs.existsSync(candidate)) return candidate;
  const ext = path.extname(safe);
  const base = path.basename(safe, ext);
  for (let i = 1; i < 10_000; i++) {
    candidate = path.join(destDir, `${base} (${i})${ext}`);
    if (!fs.existsSync(candidate)) return candidate;
  }
  throw new Error(`Could not find a unique name for ${safe}`);
}

export async function copyBackupPhotoToDest(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  destPath: string,
): Promise<void> {
  if (!location || !isBackupLocation(location.kind)) {
    throw new Error('Photo is not from a phone backup.');
  }
  const override = renderPath(photo.id);
  const sourcePath = override ?? (await resolvePhotoDiskPath(photo, location));
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Source file not found.');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  await fs.promises.copyFile(sourcePath, destPath);
}

export async function downloadBackupPhotosToFolder(
  photos: PhotoRecord[],
  getLocation: (locationId: string) => ManagedLocation | undefined,
  destDir: string,
): Promise<DownloadPhotosResult> {
  const saved: string[] = [];
  const failed: { id: string; error: string }[] = [];

  fs.mkdirSync(destDir, { recursive: true });

  for (const photo of photos) {
    try {
      const location = getLocation(photo.locationId);
      const outPath = uniqueDestPath(destDir, photo.name);
      await copyBackupPhotoToDest(photo, location, outPath);
      saved.push(outPath);
    } catch (err) {
      failed.push({
        id: photo.id,
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }

  return { saved, failed };
}

export async function downloadBackupPhotoToFile(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  destFilePath: string,
): Promise<string> {
  fs.mkdirSync(path.dirname(destFilePath), { recursive: true });
  await copyBackupPhotoToDest(photo, location, destFilePath);
  return destFilePath;
}
