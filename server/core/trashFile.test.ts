import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { exportImage } from './edits';
import { createDefaultTrashItem } from './trashFile';

const TINY_PNG_BASE64 =
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-trash-test-'));
  return run(dir).finally(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  });
}

describe('trashFile', () => {
  it('createDefaultTrashItem moves a file out of its original path', async () => {
    await withTempDir(async (dir) => {
      const filePath = path.join(dir, 'sample.txt');
      fs.writeFileSync(filePath, 'delete me');
      assert.equal(fs.existsSync(filePath), true);

      await createDefaultTrashItem()(filePath);

      assert.equal(fs.existsSync(filePath), false);
    });
  });
});

describe('exportImage overwrite', () => {
  it('uses trashItem instead of permanently deleting the original file', async () => {
    await withTempDir(async (dir) => {
      const sourcePath = path.join(dir, 'photo.jpg');
      fs.writeFileSync(sourcePath, 'original');

      const trashed: string[] = [];
      const trashItem = async (filePath: string) => {
        trashed.push(filePath);
        await fs.promises.unlink(filePath);
      };

      const result = await exportImage(
        sourcePath,
        {
          photoId: 'photo-1',
          imageBase64: TINY_PNG_BASE64,
          width: 1,
          height: 1,
          format: 'jpg',
          quality: 90,
          mode: 'overwrite',
        },
        { trashItem },
      );

      assert.deepEqual(trashed, [sourcePath]);
      assert.equal(result.path, sourcePath);
      assert.equal(fs.existsSync(sourcePath), true);
      assert.ok(fs.statSync(sourcePath).size > 0);
    });
  });
});
