import { describe, expect, it } from 'vitest';
import type { PersonWithStats } from '../types';
import { kindAwareMediaLabel, searchQuerySummary } from './searchQuerySummary';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Sarah', photoCount: 10, faceCount: 8, createdAt: 0 },
];

describe('searchQuerySummary', () => {
  it('builds chips for active filters', () => {
    const chips = searchQuerySummary(
      {
        search: 'beach',
        personIds: ['p1'],
        hideNsfw: true,
        kind: 'video',
        resultLimit: 20,
        recencyIntent: true,
      },
      PEOPLE,
    );
    expect(chips.map((c) => c.label)).toEqual(
      expect.arrayContaining(['"beach"', 'Sarah', 'Hide NSFW', 'Videos', 'Most recent 20']),
    );
  });
});

describe('kindAwareMediaLabel', () => {
  it('uses kind-specific labels', () => {
    expect(kindAwareMediaLabel('video', 1)).toBe('1 video');
    expect(kindAwareMediaLabel('video', 3)).toBe('3 videos');
    expect(kindAwareMediaLabel('all', 2)).toBe('2 items');
  });
});
