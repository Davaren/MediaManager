import { describe, expect, it } from 'vitest';
import {
  countLoadedPhotos,
  estimateGridContentHeight,
  LIBRARY_PAGE_SIZE,
} from './photoPagination';
import type { PhotoSection } from './types';

function section(photos: number): PhotoSection {
  return {
    title: '',
    photos: Array.from({ length: photos }, (_, i) => ({
      id: `p-${i}`,
      name: `p-${i}.jpg`,
      ext: '.jpg',
      kind: 'photo' as const,
      size: 1,
      mtimeMs: 1,
      locationId: 'loc',
    })),
  };
}

describe('photoPagination', () => {
  it('estimateGridContentHeight grows with totalCount', () => {
    const base = {
      columns: 4,
      rowHeight: 160,
      gap: 8,
    };
    const small = estimateGridContentHeight({ ...base, totalCount: 100 });
    const large = estimateGridContentHeight({ ...base, totalCount: 2000 });
    expect(large).toBeGreaterThan(small);
  });

  it('estimateGridContentHeight returns padding for empty library', () => {
    expect(
      estimateGridContentHeight({
        totalCount: 0,
        columns: 4,
        rowHeight: 160,
        gap: 8,
        detailsHeaderHeight: 32,
      }),
    ).toBe(72);
  });

  it('countLoadedPhotos sums photos across pages', () => {
    const pages = [
      { sections: [section(400)] },
      { sections: [section(250)] },
    ];
    expect(countLoadedPhotos(pages)).toBe(650);
  });

  it('LIBRARY_PAGE_SIZE is 400', () => {
    expect(LIBRARY_PAGE_SIZE).toBe(400);
  });
});
