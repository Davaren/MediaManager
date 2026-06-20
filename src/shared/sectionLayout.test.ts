import { describe, expect, it } from 'vitest';
import {
  boundaryTitleForIndex,
  computeSectionBoundariesFromRecords,
} from './sectionLayout';

describe('sectionLayout', () => {
  it('computes boundaries from records without full summaries', () => {
    const records = [
      { ext: '.jpg', mtimeMs: Date.UTC(2024, 0, 15), birthtimeMs: undefined },
      { ext: '.jpg', mtimeMs: Date.UTC(2024, 1, 2), birthtimeMs: undefined },
      { ext: '.mp4', mtimeMs: Date.UTC(2023, 5, 1), birthtimeMs: undefined },
    ];
    const boundaries = computeSectionBoundariesFromRecords(records, () => undefined, 'year');
    expect(boundaries).toEqual([
      { flatOffset: 0, title: '2024' },
      { flatOffset: 2, title: '2023' },
    ]);
  });

  it('boundaryTitleForIndex uses binary search', () => {
    const boundaries = [
      { flatOffset: 0, title: 'A' },
      { flatOffset: 10, title: 'B' },
      { flatOffset: 25, title: 'C' },
    ];
    expect(boundaryTitleForIndex(boundaries, 0)).toBe('A');
    expect(boundaryTitleForIndex(boundaries, 9)).toBe('A');
    expect(boundaryTitleForIndex(boundaries, 10)).toBe('B');
    expect(boundaryTitleForIndex(boundaries, 99)).toBe('C');
  });
});
