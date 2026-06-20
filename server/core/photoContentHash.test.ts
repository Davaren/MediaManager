import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initWritableSqliteBackend } from './sqlite/writableDb';
import { HashStore } from './hashStore';
import { ensureDhash } from './photoContentHash';

describe('photoContentHash', () => {
  let tmpDir: string;
  let store: HashStore;

  before(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-pch-'));
    store = new HashStore({
      dbPath: path.join(tmpDir, 'hashes.db'),
      legacyJsonPath: path.join(tmpDir, 'hashes.json'),
    });
  });

  after(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('ensureDhash reuses cached value without recomputing', async () => {
    const meta = {
      photoId: 'cached',
      locationId: 'loc',
      size: 10,
      mtimeMs: 5,
      kind: 'photo',
    };
    store.syncMeta(meta);
    store.upsert('cached', { dhash: 'abc0000000000000' }, meta);
    store.flush();

    const dhash = await ensureDhash(store, meta, '/nonexistent/path.jpg');
    assert.equal(dhash, 'abc0000000000000');
  });
});
