import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { removeEmptyDirs } from './emptyDirs';

function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-empty-dirs-'));
  return run(dir).finally(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  });
}

function mkdirp(...parts: string[]): void {
  const full = path.join(...parts);
  fs.mkdirSync(full, { recursive: true });
}

describe('removeEmptyDirs', () => {
  it('removes a single empty folder', async () => {
    await withTempDir(async (root) => {
      mkdirp(root, 'empty');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 1);
      assert.equal(fs.existsSync(path.join(root, 'empty')), false);
    });
  });

  it('removes nested empty folders recursively', async () => {
    await withTempDir(async (root) => {
      mkdirp(root, 'a', 'b', 'c');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 3);
      assert.equal(fs.existsSync(path.join(root, 'a')), false);
    });
  });

  it('removes parents after nested children are cleared', async () => {
    await withTempDir(async (root) => {
      mkdirp(root, 'year', 'month', 'day');
      mkdirp(root, 'year', 'month', 'other-day');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 4);
      assert.equal(fs.existsSync(path.join(root, 'year')), false);
    });
  });

  it('keeps folders that still contain files', async () => {
    await withTempDir(async (root) => {
      const keep = path.join(root, 'keep');
      const empty = path.join(root, 'keep', 'empty');
      mkdirp(empty);
      fs.writeFileSync(path.join(keep, 'photo.jpg'), 'x');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 1);
      assert.equal(fs.existsSync(empty), false);
      assert.equal(fs.existsSync(keep), true);
    });
  });

  it('never removes the root folder', async () => {
    await withTempDir(async (root) => {
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 0);
      assert.equal(fs.existsSync(root), true);
    });
  });

  it('treats folders with only Thumbs.db as empty', async () => {
    await withTempDir(async (root) => {
      const empty = path.join(root, 'stale');
      mkdirp(empty);
      fs.writeFileSync(path.join(empty, 'Thumbs.db'), 'thumb-cache');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 1);
      assert.equal(fs.existsSync(empty), false);
    });
  });

  it('treats folders with only desktop.ini as empty', async () => {
    await withTempDir(async (root) => {
      const empty = path.join(root, 'stale');
      mkdirp(empty);
      fs.writeFileSync(path.join(empty, 'desktop.ini'), '[.ShellClassInfo]');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 1);
      assert.equal(fs.existsSync(empty), false);
    });
  });

  it('walks nested directories even when readdir withFileTypes would be unreliable', async () => {
    await withTempDir(async (root) => {
      mkdirp(root, 'level1', 'level2', 'level3');
      const removed = await removeEmptyDirs(root);
      assert.equal(removed, 3);
      assert.equal(fs.existsSync(path.join(root, 'level1')), false);
    });
  });
});
