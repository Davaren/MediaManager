import { describe, expect, it } from 'vitest';
import type { PersonWithStats } from '../types';
import { parseLibrarySearchInput } from './parseLibrarySearchInput';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
];

describe('parseLibrarySearchInput', () => {
  it('resolves person names', () => {
    const state = parseLibrarySearchInput('photos of Sarah', { people: PEOPLE });
    expect(state.personIds).toEqual(['p1']);
    expect(state.search).toBeUndefined();
  });

  it('does not keep prior FTS text when parsing a new person query', () => {
    const state = parseLibrarySearchInput('photos of Sarah', {
      people: PEOPLE,
      baseState: { search: 'vacation', rawInput: 'vacation' },
    });
    expect(state.personIds).toEqual(['p1']);
    expect(state.search).toBeUndefined();
  });

  it('does not FTS the full raw omnibox text', () => {
    const state = parseLibrarySearchInput('photos of Sarah rank 4+', { people: PEOPLE });
    expect(state.personIds).toEqual(['p1']);
    expect(state.minRating).toBe(4);
    expect(state.search).toBeUndefined();
  });

  it('parses nsfw only intent', () => {
    const state = parseLibrarySearchInput('nsfw photos', { people: PEOPLE });
    expect(state.nsfwOnly).toBe(true);
  });

  it('does not treat hide nsfw as a search filter', () => {
    const state = parseLibrarySearchInput('hide nsfw beach', { people: PEOPLE });
    expect(state.nsfwOnly).toBeUndefined();
    expect(state.search).toBe('beach');
  });

  it('parses kind and limit together', () => {
    const state = parseLibrarySearchInput('most recent 20 videos', { people: PEOPLE });
    expect(state.kind).toBe('video');
    expect(state.resultLimit).toBe(20);
    expect(state.recencyIntent).toBe(true);
  });

  it('parses rating filter', () => {
    const state = parseLibrarySearchInput('photos of Sarah rank 4+', { people: PEOPLE });
    expect(state.personIds).toEqual(['p1']);
    expect(state.minRating).toBe(4);
    expect(state.search).toBeUndefined();
  });

  it('parses alone as mappedPeopleCount 1', () => {
    const state = parseLibrarySearchInput('photos of Sarah alone', { people: PEOPLE });
    expect(state.mappedPeopleCount).toBe(1);
  });

  it('parses bare multi-person omnibox input', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 1, faceCount: 1, createdAt: 0 },
      { id: 'p', name: 'Paige', photoCount: 1, faceCount: 1, createdAt: 0 },
      { id: 'j', name: 'Jaden', photoCount: 1, faceCount: 1, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('darren, paige, and jaden', { people });
    expect(state.personIds).toEqual(['d', 'p', 'j']);
    expect(state.personMatch).toBe('all');
    expect(state.search).toBeUndefined();
  });

  it('resolves full name query when person stored with first name only', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 156, faceCount: 150, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('photos of Darren Downtain', { people });
    expect(state.personIds).toEqual(['d']);
    expect(state.search).toBeUndefined();
  });

  it('resolves bare full name via prefix match', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 156, faceCount: 150, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('Darren Downtain', { people });
    expect(state.personIds).toEqual(['d']);
    expect(state.search).toBeUndefined();
  });

  it('sets disambiguation when name matches multiple people', () => {
    const people = [
      { id: 'c1', name: 'Chris One', photoCount: 5, faceCount: 4, createdAt: 0 },
      { id: 'c2', name: 'Chris Two', photoCount: 5, faceCount: 4, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('photos of Chris', { people });
    expect(state.personIds).toBeUndefined();
    expect(state.personDisambiguation?.query).toBe('Chris');
    expect(state.personDisambiguation?.optionIds).toEqual(['c1', 'c2']);
  });

  it('parses bare darren or tammara as person union without tag overlap', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 10, faceCount: 8, createdAt: 0 },
      { id: 't', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('darren or tammara', { people });
    expect(state.personIds).toEqual(['d', 't']);
    expect(state.personMatch).toBe('any');
    expect(state.tags).toBeUndefined();
    expect(state.search).toBeUndefined();
  });

  it('parses photos of darren or tammara without spurious tags', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 10, faceCount: 8, createdAt: 0 },
      { id: 't', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('photos of darren or tammara', { people });
    expect(state.personIds).toEqual(['d', 't']);
    expect(state.personMatch).toBe('any');
    expect(state.kind).toBe('photo');
    expect(state.tags).toBeUndefined();
  });

  it('parses photos of darren and tammara as same-photo filter', () => {
    const people = [
      { id: 'd', name: 'Darren', photoCount: 10, faceCount: 8, createdAt: 0 },
      { id: 't', name: 'Tammara', photoCount: 25, faceCount: 20, createdAt: 0 },
    ];
    const state = parseLibrarySearchInput('photos of darren and tammara', { people });
    expect(state.personIds).toEqual(['d', 't']);
    expect(state.personMatch).toBe('all');
    expect(state.tags).toBeUndefined();
  });
});
