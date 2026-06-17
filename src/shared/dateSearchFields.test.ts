import { describe, expect, it } from 'vitest';
import { collectDateSearchFields } from './dateSearchFields';
import { PhotoSearchIndex } from './searchIndex';

describe('collectDateSearchFields', () => {
  it('includes year, month, and ISO date strings', () => {
    const fields = collectDateSearchFields(new Date(2024, 5, 15).getTime());
    expect(fields).toContain('2024');
    expect(fields.some((f) => f.includes('2024-06-15') || f.includes('2024-6-15'))).toBe(true);
    expect(fields.some((f) => f.toLowerCase().includes('june'))).toBe(true);
  });

  it('returns nothing for invalid timestamps', () => {
    expect(collectDateSearchFields(0)).toEqual([]);
    expect(collectDateSearchFields(Number.NaN)).toEqual([]);
  });
});

describe('PhotoSearchIndex date search', () => {
  it('matches photos by year and month tokens', () => {
    const index = new PhotoSearchIndex();
    index.indexPhoto('p1', ['vacation.jpg', ...collectDateSearchFields(new Date(2024, 5, 15).getTime())]);
    index.indexPhoto('p2', ['holiday.jpg', ...collectDateSearchFields(new Date(2019, 5, 20).getTime())]);

    const byYear = index.search(['p1', 'p2'], '2024');
    expect(byYear.has('p1')).toBe(true);
    expect(byYear.has('p2')).toBe(false);

    const byMonthYear = index.search(['p1', 'p2'], 'june 2024');
    expect(byMonthYear.has('p1')).toBe(true);
    expect(byMonthYear.has('p2')).toBe(false);

    const combined = index.search(['p1', 'p2'], 'holiday 2019');
    expect(combined.has('p2')).toBe(true);
    expect(combined.has('p1')).toBe(false);
  });
});
