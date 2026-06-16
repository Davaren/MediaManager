import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import sharp from 'sharp';
import type { PersonDetail, PhotoAnalysisDetail, PhotoRecord } from '../../../src/shared/types';
import { exportPersonToFolder } from './personExport';

function withTempDir(run: (dir: string) => Promise<void>): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-person-export-'));
  return run(dir).finally(() => {
    try {
      fs.rmSync(dir, { recursive: true, force: true });
    } catch {}
  });
}

async function writeTestImage(filePath: string): Promise<void> {
  await sharp({
    create: { width: 32, height: 24, channels: 3, background: { r: 120, g: 80, b: 40 } },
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

describe('exportPersonToFolder', () => {
  it('writes index, assets, and photo pages with relative links', async () => {
    await withTempDir(async (destDir) => {
      const imagePath = path.join(destDir, 'source-test.jpg');
      await writeTestImage(imagePath);
      const photo = makePhoto('photo-1', imagePath);

      const detail: PersonDetail = {
        person: {
          id: 'person-1',
          name: 'Test Person',
          createdAt: 1,
          photoCount: 1,
          faceCount: 1,
          sampleFaceIds: ['face-1'],
        },
        photoIds: ['photo-1'],
        faces: [{ faceId: 'face-1', photoId: 'photo-1' }],
      };

      const analysis: PhotoAnalysisDetail = {
        analysis: {
          photoId: 'photo-1',
          sceneTags: [{ tag: 'outdoor', score: 0.9 }],
          suggestedTags: ['park'],
          faceIds: ['face-1'],
          analyzedAt: 1,
          status: 'done',
        },
        faces: [
          {
            id: 'face-1',
            photoId: 'photo-1',
            personId: 'person-1',
            box: { x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
            embedding: [],
            confidence: 0.95,
          },
        ],
        people: [{ id: 'person-1', name: 'Test Person', createdAt: 1 }],
      };

      const result = await exportPersonToFolder('person-1', destDir, {
        getPersonDetail: () => detail,
        getPhoto: (id) => (id === 'photo-1' ? photo : undefined),
        getPhotoAnalysis: () => analysis,
        getMetadata: () => ({ caption: 'A test photo', tags: ['demo'] }),
        getLocation: () => undefined,
      });

      assert.ok(result.rootDir);
      assert.equal(result.personName, 'Test Person');
      assert.equal(result.photos.saved, 1);
      assert.equal(fs.existsSync(path.join(result.rootDir, 'index.html')), true);
      assert.equal(fs.existsSync(path.join(result.rootDir, 'assets', 'style.css')), true);
      assert.equal(fs.existsSync(path.join(result.rootDir, 'README.txt')), true);

      const indexHtml = fs.readFileSync(path.join(result.rootDir, 'index.html'), 'utf8');
      assert.match(indexHtml, /href="photos\/0001-source-test\.html"/);
      assert.match(indexHtml, /id="photo-search"/);

      const photosDir = path.join(result.rootDir, 'photos');
      const photoPages = fs.readdirSync(photosDir).filter((f) => f.endsWith('.html'));
      assert.equal(photoPages.length, 1);
      const detailHtml = fs.readFileSync(path.join(photosDir, photoPages[0]!), 'utf8');
      assert.match(detailHtml, /href="\.\.\/index\.html"/);
      assert.match(detailHtml, /A test photo/);
    });
  });

  it('records per-photo failures without aborting', async () => {
    await withTempDir(async (destDir) => {
      const detail: PersonDetail = {
        person: {
          id: 'person-1',
          name: 'Test Person',
          createdAt: 1,
          photoCount: 2,
          faceCount: 2,
          sampleFaceIds: [],
        },
        photoIds: ['missing', 'bad'],
        faces: [],
      };

      const badPath = path.join(destDir, 'bad.jpg');
      await writeTestImage(badPath);
      const badPhoto = makePhoto('bad', badPath);
      fs.writeFileSync(badPhoto.path, 'invalid', { flag: 'w' });

      const result = await exportPersonToFolder('person-1', destDir, {
        getPersonDetail: () => detail,
        getPhoto: (id) => {
          if (id === 'missing') return undefined;
          if (id === 'bad') return badPhoto;
          return undefined;
        },
        getPhotoAnalysis: () => null,
        getMetadata: () => null,
        getLocation: () => undefined,
      });

      assert.equal(result.photos.failed, 2);
      assert.equal(result.errors.length, 2);
      assert.equal(fs.existsSync(path.join(result.rootDir, 'index.html')), true);
    });
  });
});
