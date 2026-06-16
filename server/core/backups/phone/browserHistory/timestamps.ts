import { coreDataDateToMs } from '../../handlers/phone/dbUtils';

const CHROMIUM_EPOCH_OFFSET_MS = 11644473600000;

/** Safari History.db visit_time — Core Data seconds since 2001-01-01. */
export function safariVisitTimeToMs(raw: number | null | undefined): number {
  return coreDataDateToMs(raw) ?? 0;
}

/** Chromium History visit_time — microseconds since 1601-01-01 UTC. */
export function chromiumVisitTimeToMs(raw: number | null | undefined): number {
  if (raw === undefined || raw === null) return 0;
  return Math.floor(Number(raw) / 1000) - CHROMIUM_EPOCH_OFFSET_MS;
}

/** Firefox moz_historyvisits.visit_date — microseconds since Unix epoch. */
export function firefoxVisitTimeToMs(raw: number | null | undefined): number {
  if (raw === undefined || raw === null) return 0;
  const n = Number(raw);
  if (n > 1e15) return Math.floor(n / 1000);
  if (n > 1e12) return n;
  return n * 1000;
}

/** Legacy Android browser history.date — seconds or milliseconds since Unix epoch. */
export function legacyAndroidVisitTimeToMs(raw: number | null | undefined): number {
  if (raw === undefined || raw === null) return 0;
  const n = Number(raw);
  if (n > 1e12) return n;
  return n * 1000;
}
