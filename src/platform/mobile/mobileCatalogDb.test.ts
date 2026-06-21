import { describe, expect, it, vi, beforeEach } from 'vitest';

const mobileDbQuery = vi.fn();
const mobileDbRun = vi.fn();
const getMobileCatalogMeta = vi.fn();
const setMobileCatalogMeta = vi.fn();
const initMobileLibraryDb = vi.fn();
const saveMobileLibraryToStore = vi.fn();

vi.mock('./mobileLibraryDb', () => ({
  initMobileLibraryDb: (...args: unknown[]) => initMobileLibraryDb(...args),
  mobileDbQuery: (...args: unknown[]) => mobileDbQuery(...args),
  mobileDbRun: (...args: unknown[]) => mobileDbRun(...args),
  getMobileCatalogMeta: (...args: unknown[]) => getMobileCatalogMeta(...args),
  setMobileCatalogMeta: (...args: unknown[]) => setMobileCatalogMeta(...args),
  saveMobileLibraryToStore: (...args: unknown[]) => saveMobileLibraryToStore(...args),
}));

describe('migrateMobileCatalogFromPreferences', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    getMobileCatalogMeta.mockResolvedValue(0);
    initMobileLibraryDb.mockResolvedValue(undefined);
    saveMobileLibraryToStore.mockResolvedValue(undefined);
    mobileDbQuery.mockResolvedValue([]);
    mobileDbRun.mockResolvedValue(undefined);
  });

  it('imports legacy Preferences JSON and archives keys', async () => {
    const { migrateMobileCatalogFromPreferences } = await import('./mobileCatalogDb');
    const archive = vi.fn();
    const read = vi.fn(async (key: string) => {
      if (key === 'mm-index') {
        return JSON.stringify({
          revision: 3,
          photos: {
            p1: {
              id: 'p1',
              locationId: 'loc',
              path: '',
              name: 'a.jpg',
              ext: '.jpg',
              kind: 'photo',
              size: 100,
              mtimeMs: 1000,
              assetUri: 'content://a',
              assetId: 'aid',
            },
          },
        });
      }
      if (key === 'mm-metadata') {
        return JSON.stringify({ p1: { caption: 'hello', tags: ['trip'] } });
      }
      return null;
    });

    const migrated = await migrateMobileCatalogFromPreferences(read, archive);
    expect(migrated).toBe(true);
    expect(setMobileCatalogMeta).toHaveBeenCalledWith('catalog_migrated', 1);
    expect(archive).toHaveBeenCalledWith(['mm-index', 'mm-metadata']);
    expect(mobileDbRun).toHaveBeenCalled();
  });

  it('skips when already migrated', async () => {
    getMobileCatalogMeta.mockResolvedValue(1);
    const { migrateMobileCatalogFromPreferences } = await import('./mobileCatalogDb');
    const migrated = await migrateMobileCatalogFromPreferences(vi.fn(), vi.fn());
    expect(migrated).toBe(false);
    expect(setMobileCatalogMeta).not.toHaveBeenCalled();
  });
});
