import { describe, it, before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { resetLibraryDbForTests } from './libraryDb';
import { resetCatalogStoresForTests } from '../catalogStores';
import { initLibraryStore, resetLibraryInitForTests } from './init';

const createdDirs: string[] = [];

function useDataDir(dir: string): void {
  configurePaths({ userDataDir: dir });
  resetLibraryDbForTests();
  resetCatalogStoresForTests();
  resetLibraryInitForTests();
}

describe('initLibraryStore', () => {
  let tmpDir: string;

  before(async () => {
    await initWritableSqliteBackend();
  });

  beforeEach(() => {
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

  it('opens library.db and is idempotent', () => {
    initLibraryStore();
    useDataDir(tmpDir);
    initLibraryStore();
    assert.ok(fs.existsSync(path.join(tmpDir, 'library.db')));
  });
});
