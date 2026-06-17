import { describe, expect, it } from 'vitest';
import {
  buildDateSearchOptionsFromToolArgs,
  localDayEndMs,
  localDayStartMs,
  parseAgentDateRangeArgs,
  photoDateInRange,
} from './dateRangeQuery';

describe('parseAgentDateRangeArgs', () => {
  it('parses a single day', () => {
    const r = parseAgentDateRangeArgs({ date: '2024-06-15' });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r.dateFromMs).toBe(localDayStartMs(2024, 6, 15));
    expect(r.dateToMs).toBe(localDayEndMs(2024, 6, 15));
  });

  it('parses an inclusive date range', () => {
    const r = parseAgentDateRangeArgs({ dateFrom: '2024-01-01', dateTo: '2024-01-31' });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r.dateFromMs).toBe(localDayStartMs(2024, 1, 1));
    expect(r.dateToMs).toBe(localDayEndMs(2024, 1, 31));
  });

  it('parses year and month', () => {
    const r = parseAgentDateRangeArgs({ year: 2019, month: 2 });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r.dateFromMs).toBe(localDayStartMs(2019, 2, 1));
    expect(r.dateToMs).toBe(localDayEndMs(2019, 2, 28));
  });

  it('parses year only', () => {
    const r = parseAgentDateRangeArgs({ year: 2020 });
    expect('error' in r).toBe(false);
    if ('error' in r) return;
    expect(r.dateFromMs).toBe(localDayStartMs(2020, 1, 1));
    expect(r.dateToMs).toBe(localDayEndMs(2020, 12, 31));
  });

  it('rejects invalid input', () => {
    expect(parseAgentDateRangeArgs({}).error).toMatch(/Specify date/);
    expect(parseAgentDateRangeArgs({ date: 'bad' }).error).toMatch(/Invalid date/);
    expect(
      parseAgentDateRangeArgs({ dateFrom: '2024-06-02', dateTo: '2024-06-01' }).error,
    ).toMatch(/dateFrom must be/);
  });
});

describe('photoDateInRange', () => {
  it('matches inclusive bounds', () => {
    const from = localDayStartMs(2024, 6, 1);
    const to = localDayEndMs(2024, 6, 30);
    const mid = localDayStartMs(2024, 6, 15) + 12 * 60 * 60 * 1000;
    expect(photoDateInRange(mid, { dateFromMs: from, dateToMs: to })).toBe(true);
    expect(photoDateInRange(from - 1, { dateFromMs: from, dateToMs: to })).toBe(false);
    expect(photoDateInRange(to + 1, { dateFromMs: from, dateToMs: to })).toBe(false);
  });
});

describe('buildDateSearchOptionsFromToolArgs', () => {
  it('builds query options with scope', () => {
    const opts = buildDateSearchOptionsFromToolArgs({ year: 2023, month: 7 }, ['loc-a']);
    expect('error' in opts).toBe(false);
    if ('error' in opts) return;
    expect(opts.sort).toBe('date-desc');
    expect(opts.locationIds).toEqual(['loc-a']);
    expect(opts.dateFromMs).toBeDefined();
  });
});
