import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { heicCachePath, evictHeicCacheIfNeeded } from './heic';
import { decodeSemaphore } from './semaphore';

export const TIFF_EXTENSIONS = new Set(['.tif', '.tiff']);

export function isTiffPath(filePath: string, ext?: string): boolean {
  if (TIFF_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return true;
  if (ext && TIFF_EXTENSIONS.has(ext.toLowerCase())) return true;
  return false;
}

/** Decodes TIFF to JPEG via sharp. Throws if the file can't be read. */
export async function convertTiffToJpeg(sourcePath: string, outPath: string): Promise<void> {
  return decodeSemaphore.acquire(async () => {
    const tmp = `${outPath}.tmp-${process.pid}`;
    await sharp(sourcePath, { sequentialRead: true, failOn: 'truncated' })
      .rotate()
      .jpeg({ quality: 85, mozjpeg: true })
      .toFile(tmp);
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) {
      throw new Error(`Could not decode ${sourcePath}`);
    }
    fs.renameSync(tmp, outPath);
  });
}

const displayInFlight = new Map<string, Promise<string>>();

/** Returns a cached JPEG path suitable for browser display. Reuses the HEIC display cache. */
export async function getTiffDisplayPath(
  id: string,
  sourcePath: string,
  overrideSource?: string,
): Promise<string> {
  const effective = overrideSource ?? sourcePath;
  const out = heicCachePath(id);
  const cacheKey = overrideSource ? `${id}:tiff:override` : `${id}:tiff`;

  if (fs.existsSync(out)) {
    if (!overrideSource) {
      try {
        if (fs.statSync(out).mtimeMs >= fs.statSync(effective).mtimeMs) {
          return out;
        }
      } catch {
        return out;
      }
    }
    try {
      fs.unlinkSync(out);
    } catch {}
  }

  const existing = displayInFlight.get(cacheKey);
  if (existing) return existing;

  const job = (async () => {
    try {
      await convertTiffToJpeg(effective, out);
      evictHeicCacheIfNeeded();
      return out;
    } finally {
      displayInFlight.delete(cacheKey);
    }
  })();

  displayInFlight.set(cacheKey, job);
  return job;
}
