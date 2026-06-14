import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, MediaKind, ScanProgress } from '../../src/shared/types';
import {
  AUDIO_EXTENSIONS,
  IMAGE_EXTENSIONS,
  mediaKind,
  VIDEO_EXTENSIONS,
} from '../../src/shared/mediaKind';
import { normalizePathForCompare } from './pathNormalize';
import type { PhotoIndex } from './store';

export { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS, AUDIO_EXTENSIONS, mediaKind };

function isMediaFile(name: string): boolean {
  const ext = path.extname(name).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext) || AUDIO_EXTENSIONS.has(ext);
}

export function photoId(filePath: string): string {
  return crypto.createHash('sha1').update(normalizePathForCompare(filePath)).digest('hex');
}

export interface ScanLocationOptions {
  skipPrefixes?: string[];
}

function isUnderSkipPrefix(dir: string, skipPrefixes: string[]): boolean {
  const normalized = normalizePathForCompare(path.resolve(dir));
  for (const prefix of skipPrefixes) {
    const p = normalizePathForCompare(path.resolve(prefix));
    if (normalized === p || normalized.startsWith(p + path.sep)) {
      return true;
    }
  }
  return false;
}

async function* walk(dir: string, skipPrefixes: string[]): AsyncGenerator<string> {
  if (isUnderSkipPrefix(dir, skipPrefixes)) return;

  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return; // unreadable directory, skip
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!isUnderSkipPrefix(full, skipPrefixes)) {
        yield* walk(full, skipPrefixes);
      }
    } else if (entry.isFile() && isMediaFile(entry.name)) {
      yield full;
    }
  }
}

export async function scanLocation(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  options: ScanLocationOptions = {},
): Promise<void> {
  const skipPrefixes = options.skipPrefixes ?? [];
  const seen = new Set<string>();
  let found = 0;
  let processed = 0;

  for await (const filePath of walk(location.path, skipPrefixes)) {
    found++;
    const id = photoId(filePath);
    seen.add(id);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(filePath);
    } catch {
      continue;
    }

    const existing = index.get(id);
    if (existing && existing.size === stat.size && existing.mtimeMs === stat.mtimeMs) {
      processed++;
      continue; // unchanged, keep cached hashes
    }

    if (existing) {
      index.hashStore.clearHashesForPhoto(id);
    }

    const ext = path.extname(filePath).toLowerCase();
    index.upsert({
      id,
      path: filePath,
      locationId: location.id,
      name: path.basename(filePath),
      ext,
      kind: mediaKind(ext),
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
    processed++;

    if (processed % 50 === 0) {
      onProgress({ locationId: location.id, phase: 'indexing', found, processed });
    }
  }

  // Drop records for files that disappeared from this location.
  const toRemove: string[] = [];
  index.forEachByLocation(location.id, (photo) => {
    if (!seen.has(photo.id)) toRemove.push(photo.id);
  });
  for (const id of toRemove) index.remove(id);

  index.flush();
  onProgress({ locationId: location.id, phase: 'done', found, processed });
}
