import type { PhotosQueryOptions } from './types';

export interface DateRangeMs {
  dateFromMs?: number;
  dateToMs?: number;
}

export function parseIsoDateLocal(iso: string): { y: number; m: number; d: number } | null {
  const m = iso.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return null;
  const test = new Date(y, mo - 1, d);
  if (test.getFullYear() !== y || test.getMonth() !== mo - 1 || test.getDate() !== d) return null;
  return { y, m: mo, d };
}

export function localDayStartMs(y: number, m: number, d: number): number {
  return new Date(y, m - 1, d, 0, 0, 0, 0).getTime();
}

export function localDayEndMs(y: number, m: number, d: number): number {
  return new Date(y, m - 1, d, 23, 59, 59, 999).getTime();
}

export function photoDateInRange(dateTakenMs: number, range: DateRangeMs): boolean {
  if (!Number.isFinite(dateTakenMs) || dateTakenMs <= 0) return false;
  if (range.dateFromMs !== undefined && dateTakenMs < range.dateFromMs) return false;
  if (range.dateToMs !== undefined && dateTakenMs > range.dateToMs) return false;
  return true;
}

export function parseAgentDateRangeArgs(
  args: Record<string, unknown>,
): DateRangeMs | { error: string } {
  if (typeof args.date === 'string' && args.date.trim()) {
    const p = parseIsoDateLocal(args.date);
    if (!p) return { error: `Invalid date "${args.date}". Use YYYY-MM-DD.` };
    return {
      dateFromMs: localDayStartMs(p.y, p.m, p.d),
      dateToMs: localDayEndMs(p.y, p.m, p.d),
    };
  }

  const fromStr = typeof args.dateFrom === 'string' ? args.dateFrom.trim() : '';
  const toStr = typeof args.dateTo === 'string' ? args.dateTo.trim() : '';
  if (fromStr || toStr) {
    const range: DateRangeMs = {};
    if (fromStr) {
      const p = parseIsoDateLocal(fromStr);
      if (!p) return { error: `Invalid dateFrom "${fromStr}". Use YYYY-MM-DD.` };
      range.dateFromMs = localDayStartMs(p.y, p.m, p.d);
    }
    if (toStr) {
      const p = parseIsoDateLocal(toStr);
      if (!p) return { error: `Invalid dateTo "${toStr}". Use YYYY-MM-DD.` };
      range.dateToMs = localDayEndMs(p.y, p.m, p.d);
    }
    if (
      range.dateFromMs !== undefined &&
      range.dateToMs !== undefined &&
      range.dateFromMs > range.dateToMs
    ) {
      return { error: 'dateFrom must be on or before dateTo.' };
    }
    return range;
  }

  const year = typeof args.year === 'number' ? Math.floor(args.year) : undefined;
  if (year !== undefined) {
    if (year < 1970 || year > 2100) {
      return { error: 'year must be between 1970 and 2100.' };
    }
    const month = typeof args.month === 'number' ? Math.floor(args.month) : undefined;
    if (month !== undefined) {
      if (month < 1 || month > 12) return { error: 'month must be 1–12.' };
      const lastDay = new Date(year, month, 0).getDate();
      return {
        dateFromMs: localDayStartMs(year, month, 1),
        dateToMs: localDayEndMs(year, month, lastDay),
      };
    }
    return {
      dateFromMs: localDayStartMs(year, 1, 1),
      dateToMs: localDayEndMs(year, 12, 31),
    };
  }

  return { error: 'Specify date, dateFrom/dateTo, or year (optionally with month).' };
}

export function buildDateSearchOptionsFromToolArgs(
  args: Record<string, unknown>,
  scopeLocationIds?: string[],
): PhotosQueryOptions | { error: string } {
  const rangeResult = parseAgentDateRangeArgs(args);
  if ('error' in rangeResult) return rangeResult;

  const options: PhotosQueryOptions = {
    limit: 50,
    sort: 'date-desc',
    ...rangeResult,
  };

  if (typeof args.limit === 'number' && args.limit > 0) {
    options.limit = Math.min(200, Math.floor(args.limit));
  }

  if (scopeLocationIds?.length) {
    options.locationIds = scopeLocationIds;
  }

  return options;
}

export function describeDateRange(range: DateRangeMs): string {
  const fmt = (ms: number) =>
    new Date(ms).toLocaleDateString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    });
  if (range.dateFromMs !== undefined && range.dateToMs !== undefined) {
    const sameDay =
      localDayStartMs(
        new Date(range.dateFromMs).getFullYear(),
        new Date(range.dateFromMs).getMonth() + 1,
        new Date(range.dateFromMs).getDate(),
      ) ===
      localDayStartMs(
        new Date(range.dateToMs).getFullYear(),
        new Date(range.dateToMs).getMonth() + 1,
        new Date(range.dateToMs).getDate(),
      );
    if (sameDay) return fmt(range.dateFromMs);
    return `${fmt(range.dateFromMs)} – ${fmt(range.dateToMs)}`;
  }
  if (range.dateFromMs !== undefined) return `from ${fmt(range.dateFromMs)}`;
  if (range.dateToMs !== undefined) return `through ${fmt(range.dateToMs)}`;
  return 'any date';
}
