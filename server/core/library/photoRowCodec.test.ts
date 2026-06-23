import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { PhotoRecord } from '../../../src/shared/types';
import { photoAnalyzeSortDateMs, sortPhotosForAnalyzeNewestFirst } from './photoRowCodec';

function photo(id: string, dateMs: number, mtimeMs = dateMs): PhotoRecord {
  return {
    id,
    path: `/p/${id}`,
    locationId: 'loc',
    name: id,
    ext: '.jpg',
    kind: 'photo',
    size: 100,
    mtimeMs,
    effectiveDateTakenMs: dateMs,
  };
}

describe('sortPhotosForAnalyzeNewestFirst', () => {
  it('sorts by effective date descending', () => {
    const sorted = sortPhotosForAnalyzeNewestFirst([
      photo('old', 1000),
      photo('new', 3000),
      photo('mid', 2000),
    ]);
    assert.deepEqual(
      sorted.map((p) => p.id),
      ['new', 'mid', 'old'],
    );
  });

  it('falls back to mtime when capture date missing', () => {
    const a: PhotoRecord = { ...photo('a', 0), effectiveDateTakenMs: undefined, mtimeMs: 500 };
    const b: PhotoRecord = { ...photo('b', 0), effectiveDateTakenMs: undefined, mtimeMs: 900 };
    const sorted = sortPhotosForAnalyzeNewestFirst([a, b]);
    assert.deepEqual(
      sorted.map((p) => p.id),
      ['b', 'a'],
    );
  });
});

describe('photoAnalyzeSortDateMs', () => {
  it('prefers effectiveDateTakenMs over mtime', () => {
    assert.equal(photoAnalyzeSortDateMs({ ...photo('x', 2000), mtimeMs: 100 }), 2000);
  });
});
