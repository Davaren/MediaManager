import convert from 'heic-convert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { getUserDataDir } from './paths';
import { decodeSemaphore } from './semaphore';

export const HEIC_EXTENSIONS = new Set(['.heic', '.heif']);

const MAX_CACHE_BYTES = 2 * 1024 * 1024 * 1024;

export function isHeicPath(filePath: string): boolean {
  return HEIC_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

/** Decodes HEIC/HEIF to JPEG via libheif (WASM). Throws if the file can't be read. */
export async function convertHeicToJpeg(sourcePath: string, outPath: string): Promise<void> {
  return decodeSemaphore.acquire(async () => {
    const tmp = `${outPath}.tmp-${process.pid}`;
    const input = fs.readFileSync(sourcePath);
    const output = await convert({
      buffer: input,
      format: 'JPEG',
      quality: 0.85,
    });
    const jpeg = Buffer.from(output);
    if (jpeg.length === 0) {
      throw new Error(`Could not decode ${sourcePath}`);
    }
    fs.writeFileSync(tmp, jpeg);
    fs.renameSync(tmp, outPath);
  });
}

let cacheDir: string | null = null;

function getCacheDir(): string {
  if (!cacheDir) {
    cacheDir = path.join(getUserDataDir(), 'heic-cache');
    fs.mkdirSync(cacheDir, { recursive: true });
  }
  return cacheDir;
}

export function heicCachePath(id: string): string {
  return path.join(getCacheDir(), `${id}.jpg`);
}

export function evictHeicCacheIfNeeded(): void {
  const dir = getCacheDir();
  let entries: { path: string; size: number; mtimeMs: number }[];
  try {
    entries = fs.readdirSync(dir).map((name) => {
      const full = path.join(dir, name);
      const stat = fs.statSync(full);
      return { path: full, size: stat.size, mtimeMs: stat.mtimeMs };
    });
  } catch {
    return;
  }
  let total = entries.reduce((n, e) => n + e.size, 0);
  if (total <= MAX_CACHE_BYTES) return;
  entries.sort((a, b) => a.mtimeMs - b.mtimeMs);
  for (const entry of entries) {
    if (total <= MAX_CACHE_BYTES * 0.8) break;
    try {
      fs.unlinkSync(entry.path);
      total -= entry.size;
    } catch {}
  }
}

const displayInFlight = new Map<string, Promise<string>>();

export async function getHeicDisplayPath(
  id: string,
  sourcePath: string,
  overrideSource?: string,
): Promise<string> {
  const effective = overrideSource ?? sourcePath;
  const out = heicCachePath(id);
  const cacheKey = overrideSource ? `${id}:override` : id;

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
      await convertHeicToJpeg(effective, out);
      evictHeicCacheIfNeeded();
      return out;
    } finally {
      displayInFlight.delete(cacheKey);
    }
  })();

  displayInFlight.set(cacheKey, job);
  return job;
}

export function deleteHeicCache(id: string): void {
  try {
    fs.unlinkSync(heicCachePath(id));
  } catch {}
}

export function rekeyHeicCache(oldId: string, newId: string): void {
  try {
    fs.renameSync(heicCachePath(oldId), heicCachePath(newId));
  } catch {}
}

/** One-off decode for pipelines without a stable cache id. */
export async function heicToTempJpeg(sourcePath: string): Promise<string> {
  const tmp = path.join(os.tmpdir(), `pm-heic-${process.pid}-${Date.now()}.jpg`);
  await convertHeicToJpeg(sourcePath, tmp);
  return tmp;
}
