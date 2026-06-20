import { describe, expect, it } from 'vitest';
import type { PersonWithStats } from '../types';
import { parsePersonExcludeClause } from './parsePersonExcludeClause';
import { parseLibrarySearchInput, librarySearchStateToToolArgs } from './parseLibrarySearchInput';
import { buildSearchOptionsFromToolArgs } from '../buildSearchOptions';
import { toPhotosQueryOptions } from './toPhotosQueryOptions';
import { applyStructuredFilters } from '../query/applyStructuredFilters';
import type { PhotoSummary } from '../types';

const PEOPLE: PersonWithStats[] = [
  { id: 'd', name: 'Darren', photoCount: 10, faceCount: 8, createdAt: 0 },
  { id: 't', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
  { id: 'p', name: 'Paige', photoCount: 5, faceCount: 4, createdAt: 0 },
];

describe('parsePersonExcludeClause', () => {
  it('parses photos of darren without tammara', () => {
    const r = parsePersonExcludeClause('photos of darren without tammara', PEOPLE);
    expect(r.personIds).toEqual(['d']);
    expect(r.excludePersonIds).toEqual(['t']);
  });

  it('parses photos of darren but not tammara', () => {
    const r = parsePersonExcludeClause('photos of darren but not tammara', PEOPLE);
    expect(r.personIds).toEqual(['d']);
    expect(r.excludePersonIds).toEqual(['t']);
  });

  it('parses bare darren without tammara', () => {
    const r = parsePersonExcludeClause('darren without tammara', PEOPLE);
    expect(r.personIds).toEqual(['d']);
    expect(r.excludePersonIds).toEqual(['t']);
  });

  it('parses photos of darren not tammara', () => {
    const r = parsePersonExcludeClause('photos of darren not tammara', PEOPLE);
    expect(r.personIds).toEqual(['d']);
    expect(r.excludePersonIds).toEqual(['t']);
  });

  it('does not treat not nsfw as person exclusion', () => {
    const r = parsePersonExcludeClause('photos of darren not nsfw', PEOPLE);
    expect(r.excludePersonIds).toBeUndefined();
  });
});

describe('parseLibrarySearchInput person exclusion', () => {
  it('integrates exclude into search state without spurious tags', () => {
    const state = parseLibrarySearchInput('photos of darren without tammara', { people: PEOPLE });
    expect(state.personIds).toEqual(['d']);
    expect(state.excludePersonIds).toEqual(['t']);
    expect(state.tags).toBeUndefined();
    expect(state.kind).toBe('photo');
  });

  it('builds query options with excludePersonIds', () => {
    const state = parseLibrarySearchInput('photos of darren but not tammara', { people: PEOPLE });
    const opts = buildSearchOptionsFromToolArgs(librarySearchStateToToolArgs(state), PEOPLE);
    expect(opts.personIds).toEqual(['d']);
    expect(opts.excludePersonIds).toEqual(['t']);
  });

  it('round-trips exclude through library search state helpers', () => {
    const parsed = parseLibrarySearchInput('darren not tammara', { people: PEOPLE });
    const opts = toPhotosQueryOptions(parsed);
    expect(opts.personIds).toEqual(['d']);
    expect(opts.excludePersonIds).toEqual(['t']);
  });
});

describe('applyStructuredFilters excludePersonIds', () => {
  const photos: PhotoSummary[] = [
    { id: 'a', name: 'a.jpg', ext: '.jpg', kind: 'photo', size: 1, mtimeMs: 1, locationId: 'loc' },
    { id: 'b', name: 'b.jpg', ext: '.jpg', kind: 'photo', size: 1, mtimeMs: 1, locationId: 'loc' },
    { id: 'c', name: 'c.jpg', ext: '.jpg', kind: 'photo', size: 1, mtimeMs: 1, locationId: 'loc' },
  ];

  it('removes photos containing excluded person', () => {
    const byPerson = (id: string) => {
      if (id === 'd') return ['a', 'b'];
      if (id === 't') return ['b', 'c'];
      return [];
    };
    const result = applyStructuredFilters(
      photos,
      { personIds: ['d'], excludePersonIds: ['t'] },
      { photoIdsByPerson: byPerson },
    );
    expect(result.map((p) => p.id)).toEqual(['a']);
  });
});
