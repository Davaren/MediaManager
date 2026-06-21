import assert from 'node:assert/strict';
import { describe, it, before } from 'node:test';
import type { PhotoSummary } from '../../../src/shared/types';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { getAnalysisStore } from './analysisStore';
import { applyAiFilters, photoMatchesSearch } from './queryFilter';

before(async () => {
  await initWritableSqliteBackend();
});

function makePhoto(overrides: Partial<PhotoSummary> & Pick<PhotoSummary, 'id'>): PhotoSummary {
  return {
    name: 'photo.jpg',
    ext: '.jpg',
    kind: 'photo',
    size: 1000,
    mtimeMs: 0,
    locationId: 'loc-1',
    ...overrides,
  };
}

describe('queryFilter search', () => {
  it('matches filename', () => {
    const photo = makePhoto({ id: 'p1', name: 'vacation-beach.jpg' });
    assert.equal(photoMatchesSearch(photo, 'beach'), true);
    assert.equal(photoMatchesSearch(photo, 'mountain'), false);
  });

  it('matches metadata caption, notes, and tags', () => {
    const photo = makePhoto({
      id: 'p2',
      metadata: {
        caption: 'Sunset at the lake',
        notes: 'Taken from the dock',
        tags: ['summer', 'golden hour'],
        updatedAt: 0,
      },
    });
    assert.equal(photoMatchesSearch(photo, 'sunset'), true);
    assert.equal(photoMatchesSearch(photo, 'dock'), true);
    assert.equal(photoMatchesSearch(photo, 'golden'), true);
    assert.equal(photoMatchesSearch(photo, 'winter'), false);
  });

  it('matches person names and scene tags from analysis summary', () => {
    const photo = makePhoto({
      id: 'p3',
      analysis: {
        sceneTags: ['outdoor', 'park'],
        faceCount: 1,
        personNames: ['Alice Smith'],
        status: 'done',
      },
    });
    assert.equal(photoMatchesSearch(photo, 'alice'), true);
    assert.equal(photoMatchesSearch(photo, 'park'), true);
    assert.equal(photoMatchesSearch(photo, 'bob'), false);
  });

  it('matches AI caption and suggested tags from analysis store', () => {
    const photo = makePhoto({ id: 'p4' });
    getAnalysisStore().upsert({
      photoId: 'p4',
      sceneTags: [],
      suggestedTags: ['birthday', 'cake'],
      faceIds: [],
      analyzedAt: 0,
      status: 'done',
      ollamaCaption: 'A child blowing out candles on a birthday cake',
    });
    assert.equal(photoMatchesSearch(photo, 'candles'), true);
    assert.equal(photoMatchesSearch(photo, 'birthday'), true);
    assert.equal(photoMatchesSearch(photo, 'wedding'), false);
  });

  it('requires all tokens to match (AND)', () => {
    const photo = makePhoto({
      id: 'p5',
      metadata: { caption: 'Beach sunset', updatedAt: 0 },
    });
    assert.equal(photoMatchesSearch(photo, 'beach sunset'), true);
    assert.equal(photoMatchesSearch(photo, 'beach mountain'), false);
  });

  it('is case-insensitive', () => {
    const photo = makePhoto({
      id: 'p6',
      metadata: { caption: 'Golden Retriever', updatedAt: 0 },
    });
    assert.equal(photoMatchesSearch(photo, 'GOLDEN'), true);
    assert.equal(photoMatchesSearch(photo, 'retriever'), true);
  });

  it('passes through when search is empty', () => {
    const photos = [
      makePhoto({ id: 'a' }),
      makePhoto({ id: 'b', name: 'other.jpg' }),
    ];
    assert.deepEqual(applyAiFilters(photos, {}), photos);
    assert.deepEqual(applyAiFilters(photos, { search: '   ' }), photos);
  });

  it('filters photos via applyAiFilters without search (search uses PhotoSearchIndex)', () => {
    const photos = [
      makePhoto({ id: 'a', name: 'cat.jpg' }),
      makePhoto({ id: 'b', name: 'dog.jpg' }),
    ];
    const result = applyAiFilters(photos, {});
    assert.deepEqual(
      result.map((p) => p.id),
      ['a', 'b'],
    );
  });

  it('composes search with exact tag filter', () => {
    const photos = [
      makePhoto({
        id: 'a',
        metadata: { caption: 'Beach day', tags: ['vacation'], updatedAt: 0 },
      }),
      makePhoto({
        id: 'b',
        metadata: { caption: 'Beach party', tags: ['party'], updatedAt: 0 },
      }),
    ];
    const result = applyAiFilters(photos, { search: 'beach', tags: ['vacation'] });
    assert.deepEqual(
      result.map((p) => p.id),
      ['a'],
    );
  });
});
