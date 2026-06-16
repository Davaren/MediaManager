import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import type { ManagedLocation, MediaKind, PhotoRecord } from '../../../src/shared/types';
import { resolvePhotoDiskPath } from '../backups/resolve';
import { bmpToTempPng, isBmpPath } from '../bmp';
import { renderPath } from '../edits';
import { runFfmpeg } from '../ffmpeg';
import { getHeicDisplayPath, isHeicPath } from '../heic';
import { decodeSemaphore } from '../semaphore';

const DISPLAY_MAX = 2048;
const THUMB_SIZE = 320;
const BROWSER_VIDEO_EXTS = new Set(['.mp4', '.m4v', '.webm']);

export function isBrowserPlayableVideo(ext: string): boolean {
  return BROWSER_VIDEO_EXTS.has(ext.toLowerCase());
}

function parseDuration(stderr: string): number | undefined {
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000);
}

async function extractVideoFrame(sourcePath: string, id: string): Promise<string> {
  const framePath = path.join(os.tmpdir(), `pm-export-frame-${id}.png`);
  let stderr = await runFfmpeg(['-ss', '1', '-i', sourcePath, '-frames:v', '1', '-y', framePath]);
  const produced = fs.existsSync(framePath) && fs.statSync(framePath).size > 0;
  if (!produced) {
    stderr = await runFfmpeg(['-i', sourcePath, '-frames:v', '1', '-y', framePath]);
    if (!fs.existsSync(framePath) || fs.statSync(framePath).size === 0) {
      throw new Error(`ffmpeg could not extract a frame from ${sourcePath}: ${parseDuration(stderr) ?? 'unknown'}`);
    }
  }
  return framePath;
}

interface DecodeInput {
  input: string;
  cleanup: string[];
}

async function decodeRasterInput(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  kind: MediaKind,
): Promise<DecodeInput> {
  const cleanup: string[] = [];
  const override = renderPath(photo.id);
  const diskPath = override ?? (await resolvePhotoDiskPath(photo, location));

  if (kind === 'video') {
    const framePath = await decodeSemaphore.acquire(() => extractVideoFrame(diskPath, photo.id));
    cleanup.push(framePath);
    return { input: framePath, cleanup };
  }

  if (isHeicPath(diskPath)) {
    const display = await getHeicDisplayPath(photo.id, diskPath, override ?? undefined);
    return { input: display, cleanup };
  }

  if (isBmpPath(diskPath, photo.ext)) {
    const temp = await bmpToTempPng(diskPath, photo.id);
    cleanup.push(temp);
    return { input: temp, cleanup };
  }

  return { input: diskPath, cleanup };
}

function cleanupPaths(paths: string[]): void {
  for (const p of paths) {
    try {
      fs.unlinkSync(p);
    } catch {}
  }
}

export async function prepareDisplayImage(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  destPath: string,
): Promise<void> {
  const { input, cleanup } = await decodeRasterInput(photo, location, photo.kind);
  const tmp = `${destPath}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    await decodeSemaphore.acquire(() =>
      sharp(input, { failOn: 'truncated', sequentialRead: true })
        .rotate()
        .resize(DISPLAY_MAX, DISPLAY_MAX, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 85, mozjpeg: true })
        .toFile(tmp),
    );
    fs.renameSync(tmp, destPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw err;
  } finally {
    cleanupPaths(cleanup);
  }
}

export async function prepareThumbImage(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  destPath: string,
): Promise<void> {
  const { input, cleanup } = await decodeRasterInput(photo, location, photo.kind);
  const tmp = `${destPath}.tmp-${process.pid}`;
  try {
    fs.mkdirSync(path.dirname(destPath), { recursive: true });
    await decodeSemaphore.acquire(() =>
      sharp(input, { failOn: 'truncated', sequentialRead: true })
        .rotate()
        .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'attention' })
        .webp({ quality: 78 })
        .toFile(tmp),
    );
    fs.renameSync(tmp, destPath);
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    throw err;
  } finally {
    cleanupPaths(cleanup);
  }
}

export async function copyVideoOriginal(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
  destPath: string,
): Promise<void> {
  const override = renderPath(photo.id);
  const sourcePath = override ?? (await resolvePhotoDiskPath(photo, location));
  if (!fs.existsSync(sourcePath)) {
    throw new Error('Source file not found.');
  }
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  await fs.promises.copyFile(sourcePath, destPath);
}
