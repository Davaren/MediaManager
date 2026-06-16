import type { PhotoMetadata } from '../../src/shared/types';
import {
  defaultDateTakenMs,
  inferDateTakenFromPath,
  shouldCorrectStoredDateTaken,
} from '../../src/shared/photoDate';
import { readExifDateTakenMs } from './exifDate';

export async function resolveScanDateTakenMs(
  filePath: string,
  locationRoot: string,
  timestamps: { mtimeMs: number; birthtimeMs?: number },
  ext: string,
  options: { readExif?: boolean } = {},
): Promise<{ dateMs: number; authoritative: boolean }> {
  if (options.readExif !== false) {
    const exifDateMs = await readExifDateTakenMs(filePath, ext);
    if (exifDateMs !== undefined) {
      return { dateMs: exifDateMs, authoritative: true };
    }
  }

  const pathDateMs = inferDateTakenFromPath(filePath, locationRoot, timestamps.mtimeMs);
  if (pathDateMs !== undefined) {
    return { dateMs: pathDateMs, authoritative: true };
  }

  return { dateMs: defaultDateTakenMs(timestamps), authoritative: false };
}

export function resolvePathDateTakenMs(
  filePath: string,
  locationRoot: string,
  referenceMs: number,
): number | undefined {
  return inferDateTakenFromPath(filePath, locationRoot, referenceMs);
}

/** Refresh capture date for unchanged files (path folders, copy-date mistakes). */
export function resolveRefreshScanDateTakenMs(
  filePath: string,
  locationRoot: string,
  timestamps: { mtimeMs: number; birthtimeMs?: number },
  storedMetadata?: PhotoMetadata | null,
): { dateMs: number; authoritative: boolean } | null {
  const pathDateMs = inferDateTakenFromPath(filePath, locationRoot, timestamps.mtimeMs);
  if (pathDateMs !== undefined) {
    return { dateMs: pathDateMs, authoritative: true };
  }

  if (shouldCorrectStoredDateTaken(storedMetadata?.dateTakenMs, timestamps)) {
    return { dateMs: defaultDateTakenMs(timestamps), authoritative: true };
  }

  return null;
}
