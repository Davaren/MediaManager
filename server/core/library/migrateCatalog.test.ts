import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths, userDataFile } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { resetLibraryDbForTests } from './libraryDb';
import { resetLibraryInitForTests } from './init';
import { resetCatalogStoresForTests } from '../catalogStores';
import { migrateCatalogFromJsonIfNeeded, catalogRevision } from './migrateCatalog';
import { getCatalogMeta } from './libraryDb';
import { writeJsonAtomic } from '../../../src/shared/jsonStore';

describe('migrateCatalogFromJsonIfNeeded', () => {
  let tmpDir: string;

  before(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-catalog-migrate-'));
    configurePaths({ userDataDir: tmpDir });
    resetLibraryDbForTests();
    resetLibraryInitForTests();
    resetCatalogStoresForTests();
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('imports legacy index.json and archives files', () => {
    writeJsonAtomic(userDataFile('index.json'), {
      revision: 3,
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
    writeJsonAtomic(userDataFile('metadata.json'), {
      entries: { p1: { caption: 'test', updatedAt: 1 } },
    });

    migrateCatalogFromJsonIfNeeded();

    assert.equal(getCatalogMeta('catalog_migrated', 0), 1);
    assert.ok(catalogRevision() >= 3);
    assert.ok(!fs.existsSync(userDataFile('index.json')));
    assert.ok(fs.existsSync(userDataFile('index.json.migrated')));
  });
});
