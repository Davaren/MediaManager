import { describe, expect, it } from 'vitest';
import {
  buildGridLayoutModel,
  computeGridContentHeight,
  countLayoutRows,
  findFlatIndexAtScrollTop,
  findFlatIndexAtScrollTopBrute,
  findYForFlatIndex,
  layoutRowGeometry,
} from './gridLayout';

describe('gridLayout lazy helpers', () => {
  const params = {
    totalCount: 100,
    sectionBoundaries: [{ flatOffset: 0, title: 'January 2024' }],
    columns: 4,
    rowHeight: 180,
    gap: 8,
    showHeaders: true,
    detailsHeaderHeight: 0,
    viewportHeight: 800,
  };

  it('computes content height without materializing all rows', () => {
    const model = buildGridLayoutModel(params);
    expect(model.layoutRowCount).toBe(1 + Math.ceil(100 / 4));
    expect(model.contentHeight).toBeGreaterThan(800);
    expect(model.scrubberMarkers).toHaveLength(1);
  });

  it('maps flat indices to row positions', () => {
    const y0 = findYForFlatIndex(params, 0);
    const y5 = findYForFlatIndex(params, 5);
    expect(y0).not.toBeNull();
    expect(y5).not.toBeNull();
    expect(y5!).toBeGreaterThan(y0!);
  });

  it('finds flat index near scroll top', () => {
    const row = layoutRowGeometry(2, params);
    expect(row?.row.type).toBe('photos');
    const flatIndex = findFlatIndexAtScrollTop(params, row?.y ?? 0);
    expect(flatIndex).toBeGreaterThanOrEqual(0);
  });

  it('findFlatIndexAtScrollTop matches brute force for sectioned grids', () => {
    const scrollTops = [0, 50, 200, 500, 1200, 5000];
    for (const scrollTop of scrollTops) {
      expect(findFlatIndexAtScrollTop(params, scrollTop)).toBe(
        findFlatIndexAtScrollTopBrute(params, scrollTop),
      );
    }
  });

  it('findFlatIndexAtScrollTop matches brute force for large unsectioned grids', () => {
    const large = {
      totalCount: 20_000,
      sectionBoundaries: [],
      columns: 5,
      rowHeight: 180,
      gap: 8,
      showHeaders: false,
      detailsHeaderHeight: 0,
      viewportHeight: 900,
    };
    const samples = [0, 100, 1000, 10_000, 50_000, 200_000];
    for (const scrollTop of samples) {
      expect(findFlatIndexAtScrollTop(large, scrollTop)).toBe(
        findFlatIndexAtScrollTopBrute(large, scrollTop),
      );
    }
  });

  it('findFlatIndexAtScrollTop matches brute force for many grouped sections', () => {
    const boundaries: { flatOffset: number; title: string }[] = [];
    const sectionSize = 40;
    for (let i = 0; i < 200; i++) {
      boundaries.push({ flatOffset: i * sectionSize, title: `Section ${i}` });
    }
    const grouped = {
      totalCount: 200 * sectionSize,
      sectionBoundaries: boundaries,
      columns: 4,
      rowHeight: 180,
      gap: 8,
      showHeaders: true,
      detailsHeaderHeight: 0,
      viewportHeight: 800,
    };
    const model = buildGridLayoutModel(grouped);
    const scrollTops = [0, 500, 5000, 50_000, 200_000];
    for (const scrollTop of scrollTops) {
      expect(findFlatIndexAtScrollTop(grouped, scrollTop, model.sectionChunks)).toBe(
        findFlatIndexAtScrollTopBrute(grouped, scrollTop),
      );
    }
  });
});
