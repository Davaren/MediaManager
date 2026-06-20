import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { initWritableSqliteBackend } from './sqlite/writableDb';
import { HashStore } from './hashStore';

describe('HashStore', () => {
  let tmpDir: string;
  let store: HashStore;

  before(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-hash-'));
    store = new HashStore({
      dbPath: path.join(tmpDir, 'hashes.db'),
      legacyJsonPath: path.join(tmpDir, 'hashes.json'),
    });
  });

  after(() => {
    store.close();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('upserts and retrieves hashes with meta validation', () => {
    const meta = {
      photoId: 'p1',
      locationId: 'loc',
      size: 100,
      mtimeMs: 1000,
      kind: 'photo',
    };
    store.syncMeta(meta);
    store.upsert('p1', { sha256: 'abc', dhash: '0000ffff0000ffff' }, meta);
    store.flush();

    assert.deepEqual(store.get('p1', meta), {
      sha256: 'abc',
      dhash: '0000ffff0000ffff',
    });
    assert.equal(store.get('p1', { size: 999, mtimeMs: 1000 }), undefined);
  });

  it('finds exact duplicate groups by location', () => {
    const meta = (id: string) => ({
      photoId: id,
      locationId: 'loc',
      size: 100,
      mtimeMs: 1,
      kind: 'photo',
    });
    store.upsert('d1', { sha256: 'dup-sha' }, meta('d1'));
    store.upsert('d2', { sha256: 'dup-sha' }, meta('d2'));
    store.upsert('d3', { sha256: 'unique-sha' }, meta('d3'));
    store.flush();

    const groups = store.findExactDuplicateGroups(['loc']);
    assert.deepEqual(groups.get('dup-sha')?.sort(), ['d1', 'd2']);
    assert.equal(groups.has('unique-sha'), false);
  });

  it('finds duplicate sizes for sha256 pruning', () => {
    const meta = (id: string, size: number) => ({
      photoId: id,
      locationId: 'loc',
      size,
      mtimeMs: 1,
      kind: 'photo',
    });
    store.syncMeta(meta('a', 100));
    store.syncMeta(meta('b', 100));
    store.syncMeta(meta('c', 200));
    store.upsert('a', { sha256: 'sha-a' }, meta('a', 100));
    store.flush();

    const dupSizes = store.findPhotoIdsWithDuplicateSizes(['loc']);
    assert.ok(dupSizes.has('a'));
    assert.ok(dupSizes.has('b'));
    assert.equal(dupSizes.has('c'), false);
  });

  it('upsertBatch with deferFlush persists rows', () => {
    const meta = (id: string) => ({
      photoId: id,
      locationId: 'loc',
      size: 50,
      mtimeMs: 1,
      kind: 'photo',
    });
    store.upsertBatch(
      [
        { id: 'b1', patch: { sha256: 'x' }, meta: meta('b1') },
        { id: 'b2', patch: { sha256: 'y' }, meta: meta('b2') },
      ],
      { deferFlush: true },
    );
    assert.equal(store.get('b1', meta('b1'))?.sha256, 'x');
    store.flush();
  });

  it('migrates legacy hashes.json', async () => {
    const legacyDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-legacy-'));
    const legacyPath = path.join(legacyDir, 'hashes.json');
    fs.writeFileSync(
      legacyPath,
      JSON.stringify({
        hashes: {
          legacy1: { sha256: 'legacy-sha', dhash: '0000ffff0000ffff' },
        },
      }),
    );
    const legacyStore = new HashStore({
      dbPath: path.join(legacyDir, 'hashes.db'),
      legacyJsonPath: legacyPath,
    });
    assert.deepEqual(legacyStore.get('legacy1'), { sha256: 'legacy-sha', dhash: '0000ffff0000ffff' });
    assert.ok(!fs.existsSync(legacyPath));
    assert.ok(fs.existsSync(`${legacyPath}.migrated`));
    legacyStore.close();
    fs.rmSync(legacyDir, { recursive: true, force: true });
  });
});
