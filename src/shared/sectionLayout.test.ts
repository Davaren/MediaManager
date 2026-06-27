import { describe, expect, it } from 'vitest';
import type { PhotoSummary } from './types';
import {
  appendSectionBoundariesFromBatch,
  boundaryTitleForIndex,
  computeSectionBoundariesFromIdStream,
  computeSectionBoundariesFromRecords,
} from './sectionLayout';

function photo(id: string, captureTakenMs: number): PhotoSummary {
  return {
    id,
    locationId: 'loc',
    path: `/p/${id}`,
    name: id,
    ext: '.jpg',
    kind: 'photo',
    size: 1,
    mtimeMs: captureTakenMs,
    captureTakenMs,
  };
}

describe('sectionLayout', () => {
  it('computes boundaries from records without full summaries', () => {
    const records = [
      { ext: '.jpg', mtimeMs: Date.UTC(2024, 0, 15), captureTakenMs: Date.UTC(2024, 0, 15) },
      { ext: '.jpg', mtimeMs: Date.UTC(2024, 1, 2), captureTakenMs: Date.UTC(2024, 1, 2) },
      { ext: '.mp4', mtimeMs: Date.UTC(2023, 5, 1), captureTakenMs: Date.UTC(2023, 5, 1) },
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

  it('appendSectionBoundariesFromBatch continues across batches', () => {
    const boundaries: { flatOffset: number; title: string }[] = [];
    let offset = appendSectionBoundariesFromBatch(
      boundaries,
      [photo('a', Date.UTC(2024, 6, 1)), photo('b', Date.UTC(2024, 7, 1))],
      0,
      'year',
    );
    expect(boundaries).toEqual([{ flatOffset: 0, title: '2024' }]);
    offset = appendSectionBoundariesFromBatch(
      boundaries,
      [photo('c', Date.UTC(2023, 6, 1))],
      offset,
      'year',
    );
    expect(offset).toBe(3);
    expect(boundaries).toEqual([
      { flatOffset: 0, title: '2024' },
      { flatOffset: 2, title: '2023' },
    ]);
  });

  it('computeSectionBoundariesFromIdStream aggregates batches', () => {
    const boundaries = computeSectionBoundariesFromIdStream(
      [
        [photo('a', Date.UTC(2024, 6, 1))],
        [photo('b', Date.UTC(2023, 6, 1))],
      ],
      'year',
    );
    expect(boundaries).toEqual([
      { flatOffset: 0, title: '2024' },
      { flatOffset: 1, title: '2023' },
    ]);
  });
});
