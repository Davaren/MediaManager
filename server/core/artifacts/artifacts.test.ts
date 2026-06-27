import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import {
  configureArtifactPaths,
  LEGACY_FLAT_ARTIFACT_DIR_NAMES,
  libraryArtifactsRoot,
  locationArtifactsDir,
  resetArtifactPathsForTests,
  thumbnailPath,
} from './paths';
import { purgeLegacyFlatArtifactDirs, purgeLocationFileArtifactsSync } from './purge';

describe('artifact paths', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-artifacts-'));
    configurePaths({ userDataDir: root });
    resetArtifactPathsForTests();
    configureArtifactPaths(() => 'loc-1');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('writes thumbnails under library-artifacts/{locationId}/thumbs', () => {
    const p = thumbnailPath('photo-a', 'loc-1');
    assert.equal(p, path.join(root, 'library-artifacts', 'loc-1', 'thumbs', 'photo-a.webp'));
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, 'x');
    assert.ok(fs.existsSync(p));
  });
});

describe('artifact purge', () => {
  let root: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-purge-'));
    configurePaths({ userDataDir: root });
    resetArtifactPathsForTests();
    configureArtifactPaths(() => 'loc-1');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  it('removes entire location artifact tree synchronously', () => {
    const locDir = locationArtifactsDir('loc-1');
    const thumb = path.join(locDir, 'thumbs', 'p1.webp');
    fs.mkdirSync(path.dirname(thumb), { recursive: true });
    fs.writeFileSync(thumb, 'thumb');
    assert.ok(fs.existsSync(libraryArtifactsRoot()));

    purgeLocationFileArtifactsSync('loc-1');
    assert.equal(fs.existsSync(locDir), false);
  });

  it('removes legacy flat artifact directories', () => {
    for (const name of LEGACY_FLAT_ARTIFACT_DIR_NAMES) {
      const dir = path.join(root, name);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'sample.dat'), 'x');
    }

    purgeLegacyFlatArtifactDirs();
    for (const name of LEGACY_FLAT_ARTIFACT_DIR_NAMES) {
      assert.equal(fs.existsSync(path.join(root, name)), false);
    }
  });
});
