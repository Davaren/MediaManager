import { describe, expect, it } from 'vitest';
import {
  buildGridLayoutModel,
  computeGridContentHeight,
  countLayoutRows,
  findFlatIndexAtScrollTop,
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

  it('handles unsectioned grids with pure arithmetic', () => {
    const flat = {
      totalCount: 20,
      sectionBoundaries: [],
      columns: 5,
      rowHeight: 120,
      gap: 4,
      showHeaders: false,
      detailsHeaderHeight: 0,
      viewportHeight: 600,
    };
    expect(countLayoutRows(flat)).toBe(4);
    expect(computeGridContentHeight(flat)).toBeGreaterThan(0);
    expect(findYForFlatIndex(flat, 10)).not.toBeNull();
  });
});
