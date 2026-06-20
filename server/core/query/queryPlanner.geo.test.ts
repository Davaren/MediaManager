import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { collectPlannerSeeds } from './queryPlanner';
import type { QueryFilterIndex } from './queryFilterIndex';
import type { PhotoIndex } from '../store';
import type { getMetadataStore } from '../metadata';

function mockFilterIndex(overrides: Partial<QueryFilterIndex> = {}): QueryFilterIndex {
  const empty = () => new Set<string>();
  return {
    getPhotosWithAssignedPeopleCount: empty,
    getPhotosForPersonFilter: empty,
    getPhotosForTags: empty,
    getPhotosForCaptionSearch: empty,
    getPhotosInRatingRange: empty,
    getPhotosWithFaces: empty,
    getPhotosInDateRange: empty,
    getPhotosWithGeo: () => new Set(['geo-a', 'geo-b']),
    getPhotosByPlaceIds: () => new Set(['place-a']),
    getPhotosMatchingPlaceSearch: () => new Set(['place-search-a']),
    getPhotosInGeoBounds: () => new Set(['bounds-a']),
    indexPhoto: () => {},
    removePhoto: () => {},
    ...overrides,
  };
}

describe('collectPlannerSeeds geo filters', () => {
  const deps = {
    index: {
      forEachByLocation: () => {},
    } as unknown as PhotoIndex,
    metadataStore: {} as ReturnType<typeof getMetadataStore>,
    activeLocationIds: new Set(['loc-1']),
    hideLivePhotoCompanions: false,
    searchIndex: { search: () => new Set<string>() },
    filterIndex: mockFilterIndex(),
  };

  it('includes hasGeo seed when requested', () => {
    const seeds = collectPlannerSeeds({ hasGeo: true, locationIds: ['loc-1'] }, deps);
    assert.ok(seeds.some((seed) => seed.has('geo-a')));
  });

  it('includes place and bounds seeds', () => {
    const seeds = collectPlannerSeeds(
      {
        locationIds: ['loc-1'],
        placeIds: ['paris'],
        placeSearch: 'France',
        geoBounds: { north: 49, south: 48, east: 3, west: 2 },
      },
      deps,
    );
    assert.ok(seeds.some((seed) => seed.has('place-a')));
    assert.ok(seeds.some((seed) => seed.has('place-search-a')));
    assert.ok(seeds.some((seed) => seed.has('bounds-a')));
  });
});
