import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths, userDataFile } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { resetLibraryDbForTests, getCatalogMeta, isCatalogMigrationComplete } from './libraryDb';
import { resetCatalogStoresForTests } from '../catalogStores';
import { initLibraryStore, whenCatalogReady, isCatalogMigrating, resetLibraryInitForTests } from './init';
import { writeJsonAtomic } from '../../../src/shared/jsonStore';

const createdDirs: string[] = [];

function writeLegacyIndex(): void {
  writeJsonAtomic(userDataFile('index.json'), {
    revision: 2,
    photos: {
      p1: {
        id: 'p1',
        path: '/photos/a.jpg',
        locationId: 'loc1',
        name: 'a.jpg',
        ext: '.jpg',
        kind: 'photo',
        size: 100,
        mtimeMs: 1000,
      },
    },
  });
}

/** Point paths at a (possibly existing) dir and reset all library singletons. */
function useDataDir(dir: string): void {
  configurePaths({ userDataDir: dir });
  resetLibraryDbForTests();
  resetCatalogStoresForTests();
  resetLibraryInitForTests();
}

describe('initLibraryStore catalog migration gating', () => {
  let tmpDir: string;

  before(async () => {
    await initWritableSqliteBackend();
  });

  beforeEach(() => {
    // New data dir per test; previous dirs are kept until after() so closing the
    // prior DB (checkpoint/flush) does not fail on a removed directory.
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-init-'));
    createdDirs.push(tmpDir);
    useDataDir(tmpDir);
  });

  after(() => {
    resetLibraryDbForTests();
    for (const dir of createdDirs) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });

  it('runs the migration off the critical path and resolves whenCatalogReady', async () => {
    writeLegacyIndex();

    initLibraryStore();

    // Migration is scheduled (setImmediate), not run synchronously.
    assert.equal(isCatalogMigrating(), true);
    assert.equal(isCatalogMigrationComplete(), false);

    await whenCatalogReady();

    assert.equal(isCatalogMigrating(), false);
    assert.equal(isCatalogMigrationComplete(), true);
    assert.equal(getCatalogMeta('catalog_migrated', 0), 1);
  });

  it('does not report migrating once the catalog is already migrated', async () => {
    // First launch: migration runs once and completes, marking the flag.
    initLibraryStore();
    await whenCatalogReady();
    assert.equal(isCatalogMigrationComplete(), true);

    // Subsequent launch against the same data dir: catalog already migrated.
    useDataDir(tmpDir);
    initLibraryStore();
    assert.equal(isCatalogMigrating(), false);
    await whenCatalogReady();
    assert.equal(isCatalogMigrationComplete(), true);
  });

  it('is idempotent across restarts and does not re-import archived data', async () => {
    writeLegacyIndex();
    initLibraryStore();
    await whenCatalogReady();
    assert.ok(fs.existsSync(userDataFile('index.json.migrated')));
    assert.ok(!fs.existsSync(userDataFile('index.json')));

    // Restart: a second init must be a no-op (no migration, stays complete).
    useDataDir(tmpDir);
    initLibraryStore();
    assert.equal(isCatalogMigrating(), false);
    await whenCatalogReady();
    assert.equal(isCatalogMigrationComplete(), true);
  });
});
