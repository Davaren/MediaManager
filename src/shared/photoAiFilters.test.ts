import { describe, expect, it } from 'vitest';
import { applyPhotoAiFilters } from './photoAiFilters';
import type { PhotoSummary } from './types';

function photo(id: string, overrides: Partial<PhotoSummary> = {}): PhotoSummary {
  return {
    id,
    name: `${id}.jpg`,
    locationId: 'loc1',
    ext: '.jpg',
    kind: 'photo',
    size: 1,
    mtimeMs: 1,
    width: 1,
    height: 1,
    ...overrides,
  };
}

describe('applyPhotoAiFilters', () => {
  const photos = [
    photo('a', { analysis: { sceneTags: ['beach'], faceCount: 2, personNames: [], status: 'done' } }),
    photo('b', { analysis: { sceneTags: ['beach', 'sunset'], faceCount: 0, personNames: [], status: 'done' } }),
    photo('c', { metadata: { tags: ['vacation'] } }),
  ];

  it('filters by hasFaces', () => {
    const result = applyPhotoAiFilters(photos, { hasFaces: true });
    expect(result.map((p) => p.id)).toEqual(['a']);
  });

  it('requires all tags', () => {
    const result = applyPhotoAiFilters(photos, { tags: ['beach', 'sunset'] });
    expect(result.map((p) => p.id)).toEqual(['b']);
  });

  it('unions person filters by default', () => {
    const result = applyPhotoAiFilters(
      photos,
      { personIds: ['p1', 'p2'] },
      {
        photoIdsByPerson: (id) => (id === 'p1' ? ['a'] : ['b']),
      },
    );
    expect(result.map((p) => p.id)).toEqual(['a', 'b']);
  });

  it('intersects person filters when personMatch is all', () => {
    const result = applyPhotoAiFilters(
      photos,
      { personIds: ['p1', 'p2'], personMatch: 'all' },
      {
        photoIdsByPerson: (id) => {
          if (id === 'p1') return ['a', 'b'];
          if (id === 'p2') return ['b', 'c'];
          return [];
        },
      },
    );
    expect(result.map((p) => p.id)).toEqual(['b']);
  });
});
