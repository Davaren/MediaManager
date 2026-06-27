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

/** Smallest finite timestamp greater than zero, ignoring missing values. */
export function minPositiveMs(...values: Array<number | undefined | null>): number | undefined {
  let earliest: number | undefined;
  for (const value of values) {
    if (value === undefined || value === null) continue;
    if (!Number.isFinite(value) || value <= 0) continue;
    if (earliest === undefined || value < earliest) earliest = value;
  }
  return earliest;
}

export function defaultDateTakenMs(photo: { mtimeMs: number; birthtimeMs?: number }): number {
  const birthtime =
    photo.birthtimeMs !== undefined ? fileBirthtimeMs({ birthtimeMs: photo.birthtimeMs }) : undefined;
  if (birthtime !== undefined && photo.mtimeMs > 0) {
    // Prefer the older timestamp — birthtime on Windows is often the copy/import date.
    return Math.min(birthtime, photo.mtimeMs);
  }
  if (birthtime !== undefined) return birthtime;
  return photo.mtimeMs;
}

const ONE_DAY_MS = 24 * 60 * 60 * 1000;

/** True when stored metadata predates a much older file mtime (typical copy-date mistake). */
export function shouldCorrectStoredDateTaken(
  storedDateMs: number | undefined,
  photo: { mtimeMs: number; birthtimeMs?: number },
): boolean {
  if (storedDateMs === undefined || storedDateMs <= 0) return false;
  if (photo.mtimeMs <= 0) return false;
  if (storedDateMs <= photo.mtimeMs + ONE_DAY_MS) return false;
  return defaultDateTakenMs(photo) < storedDateMs;
}

export function shouldPopulateDateTaken(metadata?: PhotoMetadata | null): boolean {
  return !(metadata?.dateTakenMs !== undefined && metadata.dateTakenMs > 0);
}

/** Core Data / NSDate seconds since 2001-01-01 UTC. */
export function coreDataDateToMs(raw: number | null | undefined): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const n = Number(raw);
  if (!Number.isFinite(n) || n < 0) return undefined;
  return Math.floor(n * 1000) + Date.UTC(2001, 0, 1);
}

/** Normalize iOS Photos.sqlite ZDATECREATED (Core Data seconds since 2001). */
export function iosAssetDateToMs(raw: number | null | undefined): number | undefined {
  return coreDataDateToMs(raw);
}

function normalizePathForDate(p: string): string {
  return p.replace(/\\/g, '/').replace(/\/+$/, '');
}

function isPlausibleYear(year: number): boolean {
  return year >= 1970 && year <= 2100;
}

/**
 * Infer capture date from organizer-style folder paths, e.g.
 * `2001/photo.jpg`, `2001/03 - March/IMG.jpg`, `2001/03 - March/15/IMG.jpg`.
 */
export function inferDateTakenFromPath(
  filePath: string,
  locationRoot: string,
  referenceMs: number,
): number | undefined {
  const file = normalizePathForDate(filePath);
  const root = normalizePathForDate(locationRoot);
  const prefix = `${root}/`;
  const rel =
    file.toLowerCase() === root.toLowerCase()
      ? ''
      : file.toLowerCase().startsWith(prefix.toLowerCase())
        ? file.slice(prefix.length)
        : null;
  if (rel === null) return undefined;

  const segments = rel.split('/').filter(Boolean);
  if (segments.length < 2) return undefined;

  const ref = new Date(referenceMs);
  for (let i = 0; i < segments.length - 1; i++) {
    const yearMatch = /^(\d{4})$/.exec(segments[i]!);
    if (!yearMatch) continue;
    const year = Number(yearMatch[1]);
    if (!isPlausibleYear(year)) continue;

    let month = ref.getMonth();
    let day = ref.getDate();

    if (i + 1 < segments.length - 1) {
      const monthMatch = /^(\d{1,2})\s*-/.exec(segments[i + 1]!);
      if (monthMatch) {
        month = Number(monthMatch[1]) - 1;
        if (i + 2 < segments.length - 1 && /^\d{1,2}$/.test(segments[i + 2]!)) {
          day = Number(segments[i + 2]);
        }
      }
    }

    return new Date(
      year,
      month,
      day,
      ref.getHours(),
      ref.getMinutes(),
      ref.getSeconds(),
      ref.getMilliseconds(),
    ).getTime();
  }

  return undefined;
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
