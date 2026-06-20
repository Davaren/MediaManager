import { describe, expect, it } from 'vitest';
import { buildSearchOptionsFromToolArgs } from './buildSearchOptions';
import type { ManagedLocation, PersonWithStats } from './types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Darren Downtain', photoCount: 156, faceCount: 150, createdAt: 0 },
];

const LOCATIONS: ManagedLocation[] = [
  { id: 'loc-a', path: '/photos/a', label: 'Folder A' },
  { id: 'loc-b', path: '/photos/b', label: 'Folder B' },
];

describe('buildSearchOptionsFromToolArgs', () => {
  it('does not apply sidebar scope when personIds are set', () => {
    const options = buildSearchOptionsFromToolArgs(
      { personIds: ['p1'] },
      PEOPLE,
      ['loc-b'],
      LOCATIONS,
    );
    expect(options).not.toHaveProperty('locationIds');
  });

  it('applies sidebar scope for text search without personIds', () => {
    const options = buildSearchOptionsFromToolArgs(
      { search: 'beach' },
      PEOPLE,
      ['loc-b'],
      LOCATIONS,
    );
    expect(options.locationIds).toEqual(['loc-b']);
  });

  it('keeps explicit locationIds in args even with personIds', () => {
    const options = buildSearchOptionsFromToolArgs(
      { personIds: ['p1'], locationIds: ['loc-a'] },
      PEOPLE,
      ['loc-b'],
      LOCATIONS,
    );
    expect(options.locationIds).toEqual(['loc-a']);
  });
});
