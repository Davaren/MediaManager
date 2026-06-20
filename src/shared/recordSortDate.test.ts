import { describe, expect, it } from 'vitest';
import { recordSortDateMs } from './recordSortDate';

describe('recordSortDateMs', () => {
  const record = { id: 'p1', mtimeMs: Date.UTC(2024, 0, 1), birthtimeMs: undefined };
  const captureMs = Date.UTC(2019, 5, 15);

  it('uses metadata capture date when sqlite index date is skipped', () => {
    expect(
      recordSortDateMs(record, { dateTakenMs: captureMs }, Date.UTC(2024, 0, 1), false),
    ).toBe(captureMs);
  });

  it('uses indexed date for in-memory filter index', () => {
    const indexed = Date.UTC(2020, 0, 1);
    expect(recordSortDateMs(record, { dateTakenMs: captureMs }, indexed, true)).toBe(indexed);
  });
});
