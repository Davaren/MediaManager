import assert from 'node:assert/strict';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, describe, it } from 'node:test';
import { projectDir, resolveEffectivePhotoPath } from './edits';
import { configurePaths } from './paths';
import { configureArtifactPaths, resetArtifactPathsForTests } from './artifacts/paths';

const originalDataDir = process.env.MEDIA_MANAGER_DATA_DIR;

afterEach(() => {
  if (originalDataDir === undefined) {
    delete process.env.MEDIA_MANAGER_DATA_DIR;
  } else {
    process.env.MEDIA_MANAGER_DATA_DIR = originalDataDir;
  }
});

describe('resolveEffectivePhotoPath', () => {
  it('returns disk path when no edit render exists', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-edits-test-'));
    try {
      configurePaths({ userDataDir: root });
      resetArtifactPathsForTests();
      configureArtifactPaths(() => 'loc-test');
      const diskPath = path.join(root, 'photos', 'sample.jpg');
      assert.equal(resolveEffectivePhotoPath('photo-1', diskPath, 'loc-test'), diskPath);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it('returns render path when an edit render exists', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-edits-test-'));
    try {
      configurePaths({ userDataDir: root });
      resetArtifactPathsForTests();
      configureArtifactPaths(() => 'loc-test');
      const photoId = 'photo-2';
      const diskPath = path.join(root, 'photos', 'sample.jpg');
      const render = path.join(projectDir(photoId, 'loc-test'), 'render.png');
      fs.mkdirSync(path.dirname(render), { recursive: true });
      fs.writeFileSync(render, 'png');

      assert.equal(resolveEffectivePhotoPath(photoId, diskPath, 'loc-test'), render);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
