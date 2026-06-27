import { describe, expect, it } from 'vitest';
import { recordSortDateMs } from './recordSortDate';

describe('recordSortDateMs', () => {
  it('uses catalog captureTakenMs when present', () => {
    const indexed = Date.UTC(2020, 0, 1);
    expect(
      recordSortDateMs({
        mtimeMs: Date.UTC(2026, 5, 1),
        captureTakenMs: indexed,
        metadata: { dateTakenMs: Date.UTC(2019, 0, 1) },
      }),
    ).toBe(indexed);
  });

  it('falls back to user metadata when catalog capture missing', () => {
    const userMs = Date.UTC(2019, 5, 15);
    expect(
      recordSortDateMs({
        mtimeMs: Date.UTC(2024, 0, 1),
        metadata: { dateTakenMs: userMs },
      }),
    ).toBe(userMs);
  });

  it('returns null when no capture date', () => {
    expect(recordSortDateMs({ mtimeMs: Date.UTC(2024, 0, 1) })).toBeNull();
  });
});
