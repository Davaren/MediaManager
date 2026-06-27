import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { getLibraryDb, resetLibraryDbForTests } from './libraryDb';
import { ScanStagingSession } from './scanStaging';
import type { PhotoIndex } from '../store';

function insertPhoto(id: string, locationId: string): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, capture_taken_ms, capture_source, capture_confidence)
       VALUES (?, ?, ?, ?, '.jpg', 'photo', 1, 1, 1, 'filesystem_min', 'low')`,
    )
    .run(id, locationId, `/photos/${id}.jpg`, `${id}.jpg`);
}

function mockIndex(removed: string[]): PhotoIndex {
  return {
    hashStore: {} as PhotoIndex['hashStore'],
    getRevision: () => 0,
    get: () => undefined,
    upsert: () => {},
    remove: (id: string) => {
      removed.push(id);
    },
    removeByLocation: () => {},
    all: () => [],
    allSummaries: () => [],
    forEachByLocation: () => {},
    getIdsByLocation: () => [],
    getLocationCounts: () => ({ total: 0, byLocation: {} }),
    sync: () => ({ revision: 0, added: [], updated: [], removed: [] }),
    getChangesSince: () => [],
    setHasEditsFn: () => {},
    setGetMetadataFn: () => {},
    flush: () => {},
  };
}

describe('ScanStagingSession', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-scan-staging-'));
    configurePaths({ userDataDir: tmpDir });
    resetLibraryDbForTests();
    getLibraryDb();
  });

  afterEach(() => {
    resetLibraryDbForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('tombstones photos not staged as seen after finish', async () => {
    const locationId = 'loc-a';
    insertPhoto('keep', locationId);
    insertPhoto('gone', locationId);

    const removed: string[] = [];
    const staging = new ScanStagingSession(locationId);
    staging.addSeen('keep');
    staging.flushSeenBuffer();
    await staging.finish(mockIndex(removed));

    assert.deepEqual(removed, ['gone']);
    assert.equal(
      (
        getLibraryDb()
          .prepare('SELECT COUNT(*) AS c FROM scan_seen_staging')
          .get() as { c: number }
      ).c,
      0,
    );
  });

  it('discard leaves index untouched and clears staging tables', async () => {
    const locationId = 'loc-b';
    insertPhoto('stale', locationId);

    const removed: string[] = [];
    const staging = new ScanStagingSession(locationId);
    staging.addSeen('other');
    staging.discard();
    await staging.finish(mockIndex(removed));

    assert.deepEqual(removed, []);
    assert.equal(
      (
        getLibraryDb()
          .prepare('SELECT COUNT(*) AS c FROM scan_catalog_staging')
          .get() as { c: number }
      ).c,
      0,
    );
  });

  it('queues catalog rows to SQL and clears them on finish', async () => {
    const locationId = 'loc-c';
    insertPhoto('p1', locationId);

    const staging = new ScanStagingSession(locationId);
    staging.queueCatalog('p1', { seedEmbedded: false, captureHints: { messageDateMs: 123 } });
    staging.flushCatalogBuffer();

    assert.equal(
      (
        getLibraryDb()
          .prepare('SELECT COUNT(*) AS c FROM scan_catalog_staging')
          .get() as { c: number }
      ).c,
      1,
    );

    const index: PhotoIndex = {
      ...mockIndex([]),
      get: (id: string) =>
        id === 'p1'
          ? {
              id: 'p1',
              path: '/photos/p1.jpg',
              locationId,
              name: 'p1.jpg',
              ext: '.jpg',
              kind: 'photo',
              size: 1,
              mtimeMs: 1,
            }
          : undefined,
    };

    staging.addSeen('p1');
    await staging.finish(index);

    assert.equal(
      (
        getLibraryDb()
          .prepare('SELECT COUNT(*) AS c FROM scan_catalog_staging')
          .get() as { c: number }
      ).c,
      0,
    );
  });
});
