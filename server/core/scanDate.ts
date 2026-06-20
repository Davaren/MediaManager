import type { PhotoMetadata } from '../../src/shared/types';
import {
  defaultDateTakenMs,
  inferDateTakenFromPath,
  shouldCorrectStoredDateTaken,
} from '../../src/shared/photoDate';
import { readScanEmbeddedHints, type ScanEmbeddedHints } from './scanEmbedded';

export type { ScanEmbeddedHints };

export async function resolveScanDateTakenMs(
  filePath: string,
  locationRoot: string,
  timestamps: { mtimeMs: number; birthtimeMs?: number },
  ext: string,
  options: { readExif?: boolean; embedded?: ScanEmbeddedHints } = {},
): Promise<{ dateMs: number; authoritative: boolean; embedded: ScanEmbeddedHints }> {
  const embedded =
    options.embedded ??
    (options.readExif !== false ? await readScanEmbeddedHints(filePath, ext) : {});

  if (embedded.exifDateMs !== undefined) {
    return { dateMs: embedded.exifDateMs, authoritative: true, embedded };
  }

  const pathDateMs = inferDateTakenFromPath(filePath, locationRoot, timestamps.mtimeMs);
  if (pathDateMs !== undefined) {
    return { dateMs: pathDateMs, authoritative: true, embedded };
  }

  return { dateMs: defaultDateTakenMs(timestamps), authoritative: false, embedded };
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
