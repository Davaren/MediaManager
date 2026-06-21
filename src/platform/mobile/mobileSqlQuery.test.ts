import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { PhotosQueryOptions } from '../../shared/types';

const mobileDbQuery = vi.fn();

vi.mock('./mobileLibraryDb', () => ({
  mobileDbQuery: (...args: unknown[]) => mobileDbQuery(...args),
}));

describe('mobileSqlQuery', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('builds location count aggregate query', async () => {
    mobileDbQuery.mockResolvedValue([
      { location_id: 'loc-a', c: 3 },
      { location_id: 'loc-b', c: 2 },
    ]);
    const { getMobileLocationCounts } = await import('./mobileSqlQuery');
    const counts = await getMobileLocationCounts();
    expect(counts.total).toBe(5);
    expect(counts.byLocation).toEqual({ 'loc-a': 3, 'loc-b': 2 });
    expect(mobileDbQuery).toHaveBeenCalledWith(
      'SELECT location_id, COUNT(*) AS c FROM photos GROUP BY location_id',
    );
  });

  it('counts filtered photos via SQL', async () => {
    mobileDbQuery.mockResolvedValue([{ c: 7 }]);
    const { queryMobilePhotoIdsCount } = await import('./mobileSqlQuery');
    const options: PhotosQueryOptions = { locationIds: ['loc-a'], tags: ['trip'] };
    const count = await queryMobilePhotoIdsCount(options, ['loc-a', 'loc-b']);
    expect(count).toBe(7);
    expect(mobileDbQuery).toHaveBeenCalledWith(
      expect.stringContaining('SELECT COUNT(*) AS c FROM photos p WHERE'),
      expect.arrayContaining(['loc-a', 'trip']),
    );
  });

  it('requires fallback for unsupported AI filters', async () => {
    const { mobileQueryNeedsFallback } = await import('./mobileSqlQuery');
    expect(mobileQueryNeedsFallback({ personIds: ['p1'] })).toBe(true);
    expect(mobileQueryNeedsFallback({ locationIds: ['loc-a'] })).toBe(false);
  });
});
