import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { faceCropPath } from './faceCrop';
import {
  deletePersonAvatar,
  hasPersonAvatar,
  persistPersonAvatarFromFaceCrop,
  personAvatarPath,
} from './personAvatar';

describe('personAvatar', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-person-avatar-'));
    configurePaths({ userDataDir: tmpDir });
    fs.mkdirSync(path.join(tmpDir, 'face-crops'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'person-avatars'), { recursive: true });
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('copies a face crop into a persistent person avatar', () => {
    const faceId = 'face-1';
    const personId = 'person-1';
    const cropBytes = Buffer.alloc(128, 1);
    fs.writeFileSync(faceCropPath(faceId), cropBytes);

    assert.equal(persistPersonAvatarFromFaceCrop(personId, faceId), true);
    assert.equal(hasPersonAvatar(personId), true);
    assert.deepEqual(fs.readFileSync(personAvatarPath(personId)), cropBytes);
  });

  it('keeps the avatar after the face crop is removed', () => {
    const faceId = 'face-rep';
    const personId = 'person-rep';
    fs.writeFileSync(faceCropPath(faceId), Buffer.alloc(128, 1));

    assert.equal(persistPersonAvatarFromFaceCrop(personId, faceId), true);
    fs.unlinkSync(faceCropPath(faceId));

    assert.equal(hasPersonAvatar(personId), true);
  });

  it('deletePersonAvatar removes the stored file', () => {
    const personId = 'person-delete';
    fs.writeFileSync(personAvatarPath(personId), Buffer.alloc(128, 2));
    assert.equal(hasPersonAvatar(personId), true);

    deletePersonAvatar(personId);
    assert.equal(hasPersonAvatar(personId), false);
  });
});
