import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import { buildGridLayoutModel, layoutRowGeometry } from '../../src/components/grid/gridLayout';

describe('PhotoSearchIndex', () => {
  it('matches substring tokens with AND semantics', () => {
    const index = new PhotoSearchIndex();
    index.indexPhoto('p1', ['vacation-beach.jpg']);
    index.indexPhoto('p2', ['mountain-view.jpg']);
    const r1 = index.search(['p1', 'p2'], 'beach');
    assert.equal(r1.has('p1'), true);
    assert.equal(r1.has('p2'), false);
    const r2 = index.search(['p1', 'p2'], 'beach vacation');
    assert.equal(r2.has('p1'), true);
    assert.equal(r2.has('p2'), false);
  });
});

describe('buildGridLayoutModel', () => {
  it('builds rows for grouped boundaries', () => {
    const params = {
      totalCount: 10,
      sectionBoundaries: [
        { flatOffset: 0, title: 'Jan 2024' },
        { flatOffset: 5, title: 'Feb 2024' },
      ],
      columns: 4,
      rowHeight: 100,
      gap: 8,
      showHeaders: true,
      detailsHeaderHeight: 0,
      viewportHeight: 600,
    };
    const model = buildGridLayoutModel(params);
    const rows = [];
    for (let i = 0; i < model.layoutRowCount; i++) {
      const geo = layoutRowGeometry(i, params, model.sectionChunks);
      if (geo) rows.push(geo.row);
    }
    assert.ok(rows.some((r) => r.type === 'header'));
    assert.ok(model.contentHeight >= 600);
  });
});
