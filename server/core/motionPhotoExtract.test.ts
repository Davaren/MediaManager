import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { configurePaths } from './paths';
import { configureArtifactPaths, resetArtifactPathsForTests } from './artifacts/paths';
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
  const locationId = 'loc-motion';

  before(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-motion-'));
    configurePaths({ userDataDir: tmpDir });
    resetArtifactPathsForTests();
    configureArtifactPaths(() => locationId);
    const still = Buffer.from('FAKEJPEG');
    const motion = Buffer.from('FAKEMP4CLIP');
    sourcePath = path.join(tmpDir, 'motion.jpg');
    fs.writeFileSync(sourcePath, Buffer.concat([still, motion]));
  });

  after(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('extracts embedded motion bytes to cache', async () => {
    deleteMotionCache(photoId, locationId);
    const outPath = await extractMotionVideo(photoId, sourcePath, {
      variant: 'micro-video',
      offset: 8,
      length: 11,
    }, locationId);
    assert.equal(outPath, motionCachePath(photoId, locationId));
    assert.equal(fs.readFileSync(outPath, 'utf8'), 'FAKEMP4CLIP');
    assert.ok(fs.existsSync(`${outPath}.meta.json`));
  });

  it('rekeys cached motion files when photo id changes', async () => {
    const oldId = 'old-motion-id';
    const newId = 'new-motion-id';
    deleteMotionCache(oldId, locationId);
    deleteMotionCache(newId, locationId);

    await extractMotionVideo(oldId, sourcePath, {
      variant: 'micro-video',
      offset: 8,
      length: 11,
    }, locationId);
    rekeyMotionCache(oldId, newId, locationId);

    assert.equal(fs.existsSync(motionCachePath(oldId, locationId)), false);
    assert.equal(fs.readFileSync(motionCachePath(newId, locationId), 'utf8'), 'FAKEMP4CLIP');
  });
});
