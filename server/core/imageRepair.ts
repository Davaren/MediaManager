import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { ImageRepairItem, ImageRepairProgress, ImageRepairResult, MediaKind } from '../../src/shared/types';
import { runFfmpeg } from './ffmpeg';
import { decodeSemaphore, repairSemaphore } from './semaphore';
import { runPool } from './workPool';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { applySemaphoreLimits } from './semaphore';
import { resetDhashWorkerPool } from './dhashWorkerRunner';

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

async function validateImageUnsafe(filePath: string): Promise<ImageHealth> {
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

export async function validateImage(filePath: string): Promise<ImageHealth> {
  return repairSemaphore.acquire(() => validateImageUnsafe(filePath));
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
    if ((await validateImageUnsafe(tmp)) === 'ok') return tmp;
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
  return repairSemaphore.acquire(async () => {
    try {
      await runFfmpeg(['-err_detect', 'ignore_err', '-i', filePath, '-y', tmp]);
      if (!fs.existsSync(tmp) || fs.statSync(tmp).size === 0) return null;
      if ((await validateImageUnsafe(tmp)) === 'ok') return tmp;
      fs.unlinkSync(tmp);
      return null;
    } catch {
      try {
        fs.unlinkSync(tmp);
      } catch {}
      return null;
    }
  });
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
  const limits = getPerformanceLimits();
  applySemaphoreLimits(limits);
  resetDhashWorkerPool();

  const result: ImageRepairResult = { scanned: 0, corrupt: 0, repaired: 0, failed: 0, items: [] };
  const total = items.length;
  const force = options.force === true;

  onProgress({
    phase: force ? 'repairing' : 'checking',
    done: 0,
    total,
    label: force ? 'Repairing photos' : 'Checking photos',
  });

  const processItem = async (
    item: { id: string; name: string; path: string },
  ): Promise<{ entry: ImageRepairItem; corrupt: boolean }> => {
    const entry: ImageRepairItem = { id: item.id, name: item.name, status: 'ok' };

    if (!fs.existsSync(item.path)) {
      entry.status = 'failed';
      entry.reason = 'missing';
      return { entry, corrupt: false };
    }

    if (!isRepairableExtension(item.path)) {
      entry.status = 'skipped';
      entry.reason = 'unsupported';
      return { entry, corrupt: false };
    }

    if (fs.existsSync(backupPathFor(item.path))) {
      entry.status = 'skipped';
      entry.reason = 'backup_exists';
      return { entry, corrupt: false };
    }

    if (!force) {
      const health = await validateImage(item.path);
      if (health === 'ok') return { entry, corrupt: false };
    }

    const repair = await applyInPlaceRepair(item.path, { force });
    if (repair.status === 'repaired') {
      entry.status = 'repaired';
      entry.backupPath = repair.backupPath;
    } else if (repair.status === 'failed') {
      entry.status = 'failed';
      entry.reason = repair.reason;
    } else if (repair.reason === 'unrecoverable') {
      entry.status = 'failed';
      entry.reason = 'unrecoverable';
    } else {
      entry.status = 'skipped';
      entry.reason = repair.reason;
    }
    return { entry, corrupt: true };
  };

  const processed = await runPool(
    items,
    limits.repairConcurrency,
    async (item) => processItem(item),
    {
      isCancelled,
      onItemDone: (done, poolTotal) => {
        onProgress({
          phase: force ? 'repairing' : 'checking',
          done,
          total: poolTotal,
          label: force ? 'Repairing photos' : 'Checking photos',
        });
      },
    },
  );

  for (const { entry, corrupt } of processed) {
    result.scanned++;
    if (corrupt) result.corrupt++;
    if (entry.status === 'repaired') result.repaired++;
    else if (entry.status === 'failed') result.failed++;
    result.items.push(entry);
  }

  onProgress({ phase: 'done', done: total, total, label: 'Done' });
  return result;
}
