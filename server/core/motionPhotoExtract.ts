import * as fs from 'fs';
import { motionCachePath as artifactMotionCachePath, unlinkIfExists } from './artifacts/paths';
import { readMotionPhotoBounds, type MotionPhotoBounds } from './livePhotoMetadata';
import { ioSemaphore } from './semaphore';

export function motionCachePath(photoId: string, locationId?: string): string {
  return artifactMotionCachePath(photoId, locationId);
}

interface CacheMeta {
  sourcePath: string;
  sourceMtimeMs: number;
  sourceSize: number;
}

function readCacheMeta(outPath: string): CacheMeta | undefined {
  const metaPath = `${outPath}.meta.json`;
  try {
    return JSON.parse(fs.readFileSync(metaPath, 'utf8')) as CacheMeta;
  } catch {
    return undefined;
  }
}

function writeCacheMeta(outPath: string, meta: CacheMeta): void {
  fs.writeFileSync(`${outPath}.meta.json`, JSON.stringify(meta));
}

function cacheValid(outPath: string, sourcePath: string): boolean {
  if (!fs.existsSync(outPath)) return false;
  const meta = readCacheMeta(outPath);
  if (!meta || meta.sourcePath !== sourcePath) return false;
  try {
    const stat = fs.statSync(sourcePath);
    return meta.sourceMtimeMs === stat.mtimeMs && meta.sourceSize === stat.size;
  } catch {
    return false;
  }
}

export async function extractMotionVideo(
  photoId: string,
  sourcePath: string,
  bounds: MotionPhotoBounds,
  locationId?: string,
): Promise<string> {
  const outPath = motionCachePath(photoId, locationId);
  const tmp = `${outPath}.tmp-${process.pid}`;
  await ioSemaphore.acquire(async () => {
    const handle = await fs.promises.open(sourcePath, 'r');
    try {
      const buf = Buffer.alloc(bounds.length);
      await handle.read(buf, 0, bounds.length, bounds.offset);
      await fs.promises.writeFile(tmp, buf);
      await fs.promises.rename(tmp, outPath);
      const stat = await fs.promises.stat(sourcePath);
      writeCacheMeta(outPath, {
        sourcePath,
        sourceMtimeMs: stat.mtimeMs,
        sourceSize: stat.size,
      });
    } finally {
      await handle.close();
    }
  });
  return outPath;
}

export async function getMotionVideoPath(
  photoId: string,
  sourcePath: string,
  locationId?: string,
): Promise<string | null> {
  const outPath = motionCachePath(photoId, locationId);
  if (cacheValid(outPath, sourcePath)) return outPath;

  const bounds = await readMotionPhotoBounds(sourcePath);
  if (!bounds) return null;

  return extractMotionVideo(photoId, sourcePath, bounds, locationId);
}

export function deleteMotionCache(photoId: string, locationId?: string): void {
  const outPath = motionCachePath(photoId, locationId);
  unlinkIfExists(outPath);
  unlinkIfExists(`${outPath}.meta.json`);
}

export function rekeyMotionCache(oldId: string, newId: string, locationId?: string): void {
  const from = motionCachePath(oldId, locationId);
  const to = motionCachePath(newId, locationId);
  try {
    if (fs.existsSync(from)) fs.renameSync(from, to);
  } catch {}
  try {
    const fromMeta = `${from}.meta.json`;
    const toMeta = `${to}.meta.json`;
    if (fs.existsSync(fromMeta)) fs.renameSync(fromMeta, toMeta);
  } catch {}
}
