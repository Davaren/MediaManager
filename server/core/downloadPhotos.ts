import * as fs from 'fs';
import * as path from 'path';
import type { PhotoRecord, ManagedLocation } from '../../src/shared/types';
import { isBackupLocation } from './backups/detect';
import { resolvePhotoDiskPath } from './backups/resolve';
import { renderPath } from './edits';
import { copyAppleBundleToDir, resolveBundleMembers } from './appleMediaBundle';
import type { PhotoIndex } from './store';

export interface DownloadPhotosResult {
  saved: string[];
  failed: { id: string; error: string }[];
}

export interface DownloadPhotosOptions {
  preserveAppleOriginals?: boolean;
  index?: PhotoIndex;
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

function uniqueNameFactory(destDir: string): (name: string) => string {
  const claimed = new Set<string>();
  return (name: string) => {
    const safe = sanitizeFileName(name);
    let candidate = safe;
    let n = 2;
    while (claimed.has(candidate.toLowerCase()) || fs.existsSync(path.join(destDir, candidate))) {
      const ext = path.extname(safe);
      const base = path.basename(safe, ext);
      candidate = `${base} (${n})${ext}`;
      n++;
    }
    claimed.add(candidate.toLowerCase());
    return candidate;
  };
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
  options: DownloadPhotosOptions = {},
): Promise<DownloadPhotosResult> {
  const saved: string[] = [];
  const failed: { id: string; error: string }[] = [];
  const preserve = options.preserveAppleOriginals !== false;
  const index = options.index;

  fs.mkdirSync(destDir, { recursive: true });
  const skippedCompanions = new Set<string>();

  for (const photo of photos) {
    if (skippedCompanions.has(photo.id)) continue;

    try {
      const location = getLocation(photo.locationId);

      if (preserve && index && (photo.isLivePhoto || photo.livePhotoCompanionId)) {
        const nameFor = uniqueNameFactory(destDir);
        const paths = await copyAppleBundleToDir(photo, index, destDir, {
          resolvePath: async (record) => {
            const loc = getLocation(record.locationId);
            const override = renderPath(record.id);
            return override ?? (await resolvePhotoDiskPath(record, loc));
          },
          copyFile: async (from, to) => {
            await fs.promises.mkdir(path.dirname(to), { recursive: true });
            await fs.promises.copyFile(from, to);
          },
        }, nameFor);
        saved.push(...paths);
        const { companion } = resolveBundleMembers(photo, index);
        if (companion) skippedCompanions.add(companion.id);
        continue;
      }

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
