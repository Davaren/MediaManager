import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { faceCropPath } from './faceCrop';
import { getFacesStore, resetFacesStoreForTests, flushFacesStore } from './facesStore';
import { getPeopleStore, resetPeopleStoreForTests } from './peopleStore';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { persistPersonAvatarFromRepresentativeFace } from './personAvatar';
import { copyAvatarEmbeddingFromFace } from './personAvatarEmbedding';

describe('personAvatar embedding capture', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-avatar-embed-'));
    configurePaths({ userDataDir: tmpDir });
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
    fs.mkdirSync(path.join(tmpDir, 'face-crops'), { recursive: true });
    fs.mkdirSync(path.join(tmpDir, 'person-avatars'), { recursive: true });
  });

  afterEach(async () => {
    await flushFacesStore();
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
    resetLibraryDbForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* Windows may briefly retain SQLite file handles after close */
    }
  });

  it('copies embedding from face record onto person', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Alice');
    const embedding = [1, 0, 0];
    facesStore.replaceForPhoto('photo-1', [
      {
        box: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 },
        embedding,
        confidence: 0.95,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);
    const face = facesStore.getByPhoto('photo-1')[0]!;
    peopleStore.update(person.id, { representativeFaceId: face.id });

    assert.equal(copyAvatarEmbeddingFromFace(person.id, face.id), true);

    const updated = peopleStore.get(person.id)!;
    assert.deepEqual(updated.avatarEmbedding, embedding);
    assert.equal(updated.avatarEmbeddingVersion, CURRENT_EMBEDDING_VERSION);
  });

  it('persistPersonAvatarFromRepresentativeFace saves image and embedding', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Bob');
    facesStore.replaceForPhoto('photo-bob', [
      {
        box: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 },
        embedding: [0, 1, 0],
        confidence: 0.9,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);
    const face = facesStore.getByPhoto('photo-bob')[0]!;
    peopleStore.update(person.id, { representativeFaceId: face.id });
    fs.writeFileSync(faceCropPath(face.id), Buffer.alloc(128, 1));

    assert.equal(persistPersonAvatarFromRepresentativeFace(person.id, face.id), true);

    const updated = peopleStore.get(person.id)!;
    assert.ok(updated.avatarEmbedding?.length);
    assert.equal(updated.avatarEmbeddingVersion, CURRENT_EMBEDDING_VERSION);
  });
});
