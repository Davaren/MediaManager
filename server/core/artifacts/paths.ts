import * as fs from 'fs';
import * as path from 'path';
import { getUserDataDir } from '../paths';

export type ArtifactSubdir =
  | 'thumbs'
  | 'heic'
  | 'video'
  | 'motion'
  | 'face-crops'
  | 'edits'
  | 'backup-cache';

/** Pre-location-tree flat dirs removed on startup — do not read or write. */
export const LEGACY_FLAT_ARTIFACT_DIR_NAMES = [
  'thumbs',
  'heic-cache',
  'video-cache',
  'motion-cache',
  'face-crops',
  'edits',
  'backup-cache',
] as const;

let photoLocationResolver: ((photoId: string) => string | undefined) | null = null;

export function configureArtifactPaths(resolver: (photoId: string) => string | undefined): void {
  photoLocationResolver = resolver;
}

export function resetArtifactPathsForTests(): void {
  photoLocationResolver = null;
}

export function resolvePhotoLocationId(photoId: string, explicit?: string): string {
  const id = explicit ?? photoLocationResolver?.(photoId);
  if (!id) {
    throw new Error(`Unknown location for photo ${photoId}`);
  }
  return id;
}

export function tryResolvePhotoLocationId(photoId: string, explicit?: string): string | undefined {
  return explicit ?? photoLocationResolver?.(photoId);
}

export function libraryArtifactsRoot(): string {
  return path.join(getUserDataDir(), 'library-artifacts');
}

export function locationArtifactsDir(locationId: string): string {
  return path.join(libraryArtifactsRoot(), locationId);
}

export function locationArtifactSubdir(locationId: string, kind: ArtifactSubdir): string {
  const dir = path.join(locationArtifactsDir(locationId), kind);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function thumbnailPath(photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return path.join(locationArtifactSubdir(locId, 'thumbs'), `${photoId}.webp`);
}

export function heicCachePath(photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return path.join(locationArtifactSubdir(locId, 'heic'), `${photoId}.jpg`);
}

export function videoCachePath(photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return path.join(locationArtifactSubdir(locId, 'video'), `${photoId}.mp4`);
}

export function motionCachePath(photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return path.join(locationArtifactSubdir(locId, 'motion'), `${photoId}.mp4`);
}

export function faceCropPath(faceId: string, locationId: string): string {
  return path.join(locationArtifactSubdir(locationId, 'face-crops'), `${faceId}.jpg`);
}

export function projectDir(photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return path.join(locationArtifactSubdir(locId, 'edits'), photoId);
}

export function backupCacheDir(locationId: string): string {
  return locationArtifactSubdir(locationId, 'backup-cache');
}

export function unlinkIfExists(filePath: string): void {
  try {
    fs.unlinkSync(filePath);
  } catch {}
}

export function rmIfExists(target: string): void {
  try {
    fs.rmSync(target, { recursive: true, force: true });
  } catch {}
}

export function listHeicCacheFiles(): string[] {
  return listArtifactSubdirFiles('heic', (name) => name.endsWith('.jpg'));
}

export function listVideoCacheFiles(): string[] {
  return listArtifactSubdirFiles('video', (name) => name.endsWith('.mp4'));
}

function listArtifactSubdirFiles(
  subdir: ArtifactSubdir,
  include: (name: string) => boolean,
): string[] {
  const files: string[] = [];
  const root = libraryArtifactsRoot();
  try {
    for (const locEntry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!locEntry.isDirectory()) continue;
      const dir = path.join(root, locEntry.name, subdir);
      try {
        for (const name of fs.readdirSync(dir)) {
          if (!include(name)) continue;
          const full = path.join(dir, name);
          if (fs.statSync(full).isFile()) files.push(full);
        }
      } catch {}
    }
  } catch {}
  return files;
}
