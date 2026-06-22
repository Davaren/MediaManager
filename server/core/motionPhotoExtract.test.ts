import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths } from './paths';
import {
  deleteMotionCache,
  extractMotionVideo,
  motionCachePath,
  rekeyMotionCache,
} from './motionPhotoExtract';

describe('motionPhotoExtract', () => {
  let tmpDir: string;
  let sourcePath: string;
  const photoId = 'motion-photo-1';

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-motion-'));
    configurePaths({ userDataDir: tmpDir });
    const still = Buffer.from('FAKEJPEG');
    const motion = Buffer.from('FAKEMP4CLIP');
    sourcePath = path.join(tmpDir, 'motion.jpg');
    fs.writeFileSync(sourcePath, Buffer.concat([still, motion]));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('extracts embedded motion bytes to cache', async () => {
    deleteMotionCache(photoId);
    const outPath = await extractMotionVideo(photoId, sourcePath, {
      variant: 'micro-video',
      offset: 8,
      length: 11,
    });
    assert.equal(outPath, motionCachePath(photoId));
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'FAKEMP4CLIP');
    assert.ok(fs.existsSync(`${outPath}.meta.json`));
  });

  it('rekeys cached motion files when photo id changes', async () => {
    const oldId = 'old-motion-id';
    const newId = 'new-motion-id';
    deleteMotionCache(oldId);
    deleteMotionCache(newId);

    await extractMotionVideo(oldId, sourcePath, {
      variant: 'micro-video',
      offset: 8,
      length: 11,
    });
    rekeyMotionCache(oldId, newId);

    assert.equal(fs.existsSync(motionCachePath(oldId)), false);
    assert.equal(fs.readFileSync(motionCachePath(newId), 'utf8'), 'FAKEMP4CLIP');
  });
});
