import * as path from 'path';
import type { HashStore } from '../../../../src/shared/hashStore.types';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import { copyBackupPhotoToDest } from '../../downloadPhotos';
import { resolvePhotoDiskPath } from '../resolve';
import { ensureSha256 } from '../../photoContentHash';
import { uniqueFilePath } from './sanitize';

export interface MediaDedupContext {
  seenSha256: Map<string, string>;
  saved: number;
  skippedDupes: number;
  failed: number;
  hashStore: HashStore;
  getLocation: (locationId: string) => ManagedLocation | undefined;
}

export function createMediaDedupContext(
  hashStore: HashStore,
  getLocation: (locationId: string) => ManagedLocation | undefined,
): MediaDedupContext {
  return {
    seenSha256: new Map(),
    saved: 0,
    skippedDupes: 0,
    failed: 0,
    hashStore,
    getLocation,
  };
}

export async function resolvePhotoSha256(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  hashStore: HashStore,
): Promise<string | undefined> {
  if (!location) return undefined;
  try {
    const sourcePath = await resolvePhotoDiskPath(photo, location);
    return ensureSha256(hashStore, {
      photoId: photo.id,
      locationId: photo.locationId,
      size: photo.size,
      mtimeMs: photo.mtimeMs,
      kind: photo.kind,
    }, sourcePath);
  } catch {
    return undefined;
  }
}

export async function copyBackupPhotoDeduped(
  photo: PhotoRecord,
  destDir: string,
  ctx: MediaDedupContext,
  preferredName?: string,
): Promise<{ absolutePath: string; skipped: boolean } | null> {
  const location = ctx.getLocation(photo.locationId);
  if (!location) {
    ctx.failed++;
    return null;
  }

  try {
    const sha256 = await resolvePhotoSha256(photo, location, ctx.hashStore);
    if (!sha256) {
      ctx.failed++;
      return null;
    }

    const existing = ctx.seenSha256.get(sha256);
    if (existing) {
      ctx.skippedDupes++;
      return { absolutePath: existing, skipped: true };
    }

    const outPath = uniqueFilePath(destDir, preferredName ?? photo.name);
    await copyBackupPhotoToDest(photo, location, outPath);
    ctx.seenSha256.set(sha256, outPath);
    ctx.saved++;
    return { absolutePath: outPath, skipped: false };
  } catch {
    ctx.failed++;
    return null;
  }
}

export function relativePathFrom(baseDir: string, absolutePath: string): string {
  return path.relative(baseDir, absolutePath).split(path.sep).join('/');
}
