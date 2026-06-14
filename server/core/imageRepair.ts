import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { ImageRepairItem, ImageRepairProgress, ImageRepairResult, MediaKind } from '../../src/shared/types';
import { runFfmpeg } from './ffmpeg';
import { decodeSemaphore } from './semaphore';

import { REPAIRABLE_EXTENSIONS } from '../../src/shared/imageRepair';

export { REPAIRABLE_EXTENSIONS };

export function isRepairableExtension(filePath: string): boolean {
  return REPAIRABLE_EXTENSIONS.has(path.extname(filePath).toLowerCase());
}

export function isRepairablePath(filePath: string, kind: MediaKind): boolean {
  return kind === 'photo' && isRepairableExtension(filePath);
}

export function backupPathFor(filePath: string): string {
  return `${filePath}.bak`;
}

export type ImageHealth = 'ok' | 'corrupt' | 'unsupported';

export async function validateImage(filePath: string): Promise<ImageHealth> {
  if (!isRepairableExtension(filePath)) return 'unsupported';
  if (!fs.existsSync(filePath)) return 'corrupt';
  try {
    const meta = await sharp(filePath, { failOn: 'truncated', sequentialRead: true }).metadata();
    if (!meta.width || !meta.height) return 'corrupt';
    return 'ok';
  } catch {
    return 'corrupt';
  }
}

async function encodeSharpToFile(input: string, ext: string, out: string): Promise<void> {
  let pipeline = sharp(input, { failOn: 'none', sequentialRead: true }).rotate();
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      await pipeline.jpeg({ quality: 95, mozjpeg: true }).toFile(out);
      break;
    case '.webp':
      await pipeline.webp({ quality: 95 }).toFile(out);
      break;
    case '.tif':
    case '.tiff':
      await pipeline.tiff({ quality: 95 }).toFile(out);
      break;
    case '.avif':
      await pipeline.avif({ quality: 95 }).toFile(out);
      break;
    default:
      await pipeline.png().toFile(out);
  }
}

async function sharpRepairToTemp(filePath: string, ext: string): Promise<string | null> {
  const tmp = `${filePath}.repair-${process.pid}${ext}`;
  try {
    await decodeSemaphore.acquire(() => encodeSharpToFile(filePath, ext, tmp));
    if ((await validateImage(tmp)) === 'ok') return tmp;
    fs.unlinkSync(tmp);
    return null;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return null;
  }
}

async function ffmpegRepairToTemp(filePath: string, ext: string): Promise<string | null> {
  const outExt = ext === '.jpeg' ? '.jpg' : ext;
  const tmp = `${filePath}.repair-${process.pid}${outExt}`;
  try {
    await runFfmpeg(['-err_detect', 'ignore_err', '-i', filePath, '-y', tmp]);
    if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) return null;
    if ((await validateImage(tmp)) === 'ok') return tmp;
    fs.unlinkSync(tmp);
    return null;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return null;
  }
}

export async function repairImageToTemp(filePath: string): Promise<string | null> {
  const ext = path.extname(filePath).toLowerCase();
  if (!REPAIRABLE_EXTENSIONS.has(ext)) return null;
  return (await sharpRepairToTemp(filePath, ext)) ?? (await ffmpegRepairToTemp(filePath, ext));
}

export type InPlaceRepairResult =
  | { status: 'repaired'; backupPath: string }
  | { status: 'skipped'; reason: 'ok' | 'backup_exists' | 'unsupported' | 'unrecoverable' | 'missing' }
  | { status: 'failed'; reason: string };

export async function applyInPlaceRepair(
  filePath: string,
  options: { force?: boolean } = {},
): Promise<InPlaceRepairResult> {
  if (!fs.existsSync(filePath)) return { status: 'skipped', reason: 'missing' };
  if (!isRepairableExtension(filePath)) return { status: 'skipped', reason: 'unsupported' };

  const bak = backupPathFor(filePath);
  if (fs.existsSync(bak)) return { status: 'skipped', reason: 'backup_exists' };

  if (!options.force) {
    const health = await validateImage(filePath);
    if (health === 'ok') return { status: 'skipped', reason: 'ok' };
    if (health === 'unsupported') return { status: 'skipped', reason: 'unsupported' };
  }

  const tmp = await repairImageToTemp(filePath);
  if (!tmp) return { status: 'skipped', reason: 'unrecoverable' };

  try {
    fs.renameSync(filePath, bak);
    try {
      fs.renameSync(tmp, filePath);
    } catch (err) {
      try {
        fs.renameSync(bak, filePath);
      } catch {}
      try {
        fs.unlinkSync(tmp);
      } catch {}
      return { status: 'failed', reason: String(err instanceof Error ? err.message : err) };
    }
    return { status: 'repaired', backupPath: bak };
  } catch (err) {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return { status: 'failed', reason: String(err instanceof Error ? err.message : err) };
  }
}

export async function scanAndRepairImages(
  items: { id: string; name: string; path: string }[],
  onProgress: (p: ImageRepairProgress) => void,
  isCancelled: () => boolean,
  options: { force?: boolean } = {},
): Promise<ImageRepairResult> {
  const result: ImageRepairResult = { scanned: 0, corrupt: 0, repaired: 0, failed: 0, items: [] };
  const total = items.length;
  let done = 0;
  const force = options.force === true;

  onProgress({
    phase: force ? 'repairing' : 'checking',
    done: 0,
    total,
    label: force ? 'Repairing photos' : 'Checking photos',
  });

  for (const item of items) {
    if (isCancelled()) break;
    done++;
    result.scanned++;

    const entry: ImageRepairItem = { id: item.id, name: item.name, status: 'ok' };

    if (!fs.existsSync(item.path)) {
      entry.status = 'failed';
      entry.reason = 'missing';
      result.failed++;
      result.items.push(entry);
      onProgress({
        phase: force ? 'repairing' : 'checking',
        done,
        total,
        label: force ? 'Repairing photos' : 'Checking photos',
      });
      continue;
    }

    if (!isRepairableExtension(item.path)) {
      entry.status = 'skipped';
      entry.reason = 'unsupported';
      result.items.push(entry);
      onProgress({
        phase: force ? 'repairing' : 'checking',
        done,
        total,
        label: force ? 'Repairing photos' : 'Checking photos',
      });
      continue;
    }

    if (fs.existsSync(backupPathFor(item.path))) {
      entry.status = 'skipped';
      entry.reason = 'backup_exists';
      result.items.push(entry);
      onProgress({
        phase: force ? 'repairing' : 'checking',
        done,
        total,
        label: force ? 'Repairing photos' : 'Checking photos',
      });
      continue;
    }

    if (!force) {
      const health = await validateImage(item.path);
      if (health === 'ok') {
        result.items.push(entry);
        onProgress({ phase: 'checking', done, total, label: 'Checking photos' });
        continue;
      }
    }

    result.corrupt++;
    onProgress({ phase: 'repairing', done, total, label: 'Repairing photos' });

    const repair = await applyInPlaceRepair(item.path, { force });
    if (repair.status === 'repaired') {
      entry.status = 'repaired';
      entry.backupPath = repair.backupPath;
      result.repaired++;
    } else if (repair.status === 'failed') {
      entry.status = 'failed';
      entry.reason = repair.reason;
      result.failed++;
    } else if (repair.reason === 'unrecoverable') {
      entry.status = 'failed';
      entry.reason = 'unrecoverable';
      result.failed++;
    } else {
      entry.status = 'skipped';
      entry.reason = repair.reason;
    }

    result.items.push(entry);
    onProgress({
      phase: done >= total ? 'done' : 'repairing',
      done,
      total,
      label: done >= total ? 'Done' : 'Repairing photos',
    });
  }

  onProgress({ phase: 'done', done, total, label: 'Done' });
  return result;
}
