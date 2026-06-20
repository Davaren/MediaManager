import { describe, expect, it } from 'vitest';
import { describeExportTitle } from './describeExportTitle';
import type { PersonWithStats } from './types';

const PEOPLE: PersonWithStats[] = [
  { id: 'p1', name: 'Darren', photoCount: 1, faceCount: 1, createdAt: 0 },
  { id: 'p2', name: 'Tammara', photoCount: 1, faceCount: 1, createdAt: 0 },
];

describe('describeExportTitle', () => {
  it('joins multiple people with and when personMatch is all', () => {
    const title = describeExportTitle(
      { personIds: ['p1', 'p2'], personMatch: 'all' },
      PEOPLE,
    );
    expect(title).toBe('Darren and Tammara');
  });

  it('joins multiple people with and when personMatch is omitted', () => {
    const title = describeExportTitle({ personIds: ['p1', 'p2'] }, PEOPLE);
    expect(title).toBe('Darren and Tammara');
  });

  it('joins multiple people with or when personMatch is any', () => {
    const title = describeExportTitle(
      { personIds: ['p1', 'p2'], personMatch: 'any' },
      PEOPLE,
    );
    expect(title).toBe('Darren or Tammara');
  });

  it('appends date range and tags', () => {
    const title = describeExportTitle(
      {
        personIds: ['p1'],
        dateFromMs: Date.parse('2025-01-01'),
        dateToMs: Date.parse('2025-12-31'),
        tags: ['vacation'],
      },
      PEOPLE,
    );
    expect(title).toContain('Darren');
    expect(title).toContain('2025');
    expect(title).toContain('vacation');
  });

  it('falls back to library export', () => {
    expect(describeExportTitle({}, PEOPLE)).toBe('Library export');
  });
});
