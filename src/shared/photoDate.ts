import type { PhotoMetadata } from './types';

/** True when birthtime is present and usable (some platforms report 0 / epoch when unknown). */
export function fileBirthtimeMs(stat: { birthtimeMs: number }): number | undefined {
  const ms = stat.birthtimeMs;
  if (!Number.isFinite(ms) || ms <= 0) return undefined;
  return ms;
}

export function photoTimestampsFromStat(stat: { mtimeMs: number; birthtimeMs: number }): {
  mtimeMs: number;
  birthtimeMs?: number;
} {
  const birthtimeMs = fileBirthtimeMs(stat);
  return birthtimeMs !== undefined ? { mtimeMs: stat.mtimeMs, birthtimeMs } : { mtimeMs: stat.mtimeMs };
}

export function defaultDateTakenMs(photo: { mtimeMs: number; birthtimeMs?: number }): number {
  if (photo.birthtimeMs !== undefined) {
    const birthtime = fileBirthtimeMs({ birthtimeMs: photo.birthtimeMs });
    if (birthtime !== undefined) return birthtime;
  }
  return photo.mtimeMs;
}

export function shouldPopulateDateTaken(metadata?: PhotoMetadata | null): boolean {
  return !(metadata?.dateTakenMs !== undefined && metadata.dateTakenMs > 0);
}

/** Effective capture date: metadata override, then file created, then file modified. */
export function resolveDateTakenMs(
  photo: { mtimeMs: number; birthtimeMs?: number },
  metadata?: PhotoMetadata | null,
): number {
  if (metadata?.dateTakenMs !== undefined && metadata.dateTakenMs > 0) {
    return metadata.dateTakenMs;
  }
  return defaultDateTakenMs(photo);
}
