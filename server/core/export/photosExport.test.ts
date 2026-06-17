import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import type { PhotoAnalysisDetail, PhotoRecord } from '../../../src/shared/types';
import { exportPhotosToFolder } from './photosExport';

function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-photos-export-'));
  return run(dir).finally(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  });
}

async function writeTestImage(filePath: string): Promise<void> {
  await sharp({
    create: { width: 32, height: 24, channels: 3, background: { r: 90, g: 120, b: 200 } },
  })
    .jpeg()
    .toFile(filePath);
}

function makePhoto(id: string, filePath: string): PhotoRecord {
  const name = path.basename(filePath);
  return {
    id,
    path: filePath,
    locationId: 'loc1',
    name,
    ext: path.extname(name),
    kind: 'photo',
    size: fs.statSync(filePath).size,
    mtimeMs: 1_700_000_000_000,
    width: 32,
    height: 24,
  };
}

describe('exportPhotosToFolder', () => {
  it('writes collection index with custom title', async () => {
    await withTempDir(async (destDir) => {
      const imagePath = path.join(destDir, 'sample.jpg');
      await writeTestImage(imagePath);
      const photo = makePhoto('photo-1', imagePath);

      const result = await exportPhotosToFolder(
        {
          photoIds: ['photo-1'],
          destDir,
          collectionTitle: 'Beach day',
        },
        {
          getPhoto: (id) => (id === 'photo-1' ? photo : undefined),
          getPhotoAnalysis: () => null as PhotoAnalysisDetail | null,
          getMetadata: () => null,
          getLocation: () => ({ id: 'loc1', path: destDir, kind: 'folder', addedAt: 0 }),
        },
      );

      assert.equal(result.collectionTitle, 'Beach day');
      assert.equal(result.photos.saved, 1);
      const indexHtml = fs.readFileSync(path.join(result.rootDir, 'index.html'), 'utf8');
      assert.match(indexHtml, /Beach day/);
    });
  });
});
