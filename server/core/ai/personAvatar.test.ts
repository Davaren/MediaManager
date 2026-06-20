import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import {
  deletePersonAvatar,
  hasPersonAvatar,
  persistPersonAvatarFromRepresentativeFace,
  personAvatarPath,
} from './personAvatar';
import { copyAvatarEmbeddingFromFace } from './personAvatarEmbedding';
import { getPeopleStore, resetPeopleStoreForTests } from './peopleStore';
import { getFacesStore, resetFacesStoreForTests, flushFacesStore } from './facesStore';
import { resetLibraryDbForTests } from '../library/libraryDb';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';

describe('personAvatar', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-person-avatar-'));
    configurePaths({ userDataDir: tmpDir });
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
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

  it('deletePersonAvatar removes the stored file', () => {
    const personId = 'person-delete';
    fs.writeFileSync(personAvatarPath(personId), Buffer.alloc(128, 2));
    assert.equal(hasPersonAvatar(personId), true);

    deletePersonAvatar(personId);
    assert.equal(hasPersonAvatar(personId), false);
  });

  it('persistPersonAvatarFromRepresentativeFace saves embedding from face record', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Alice');
    facesStore.replaceForPhoto('photo-1', [
      {
        box: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 },
        embedding: [1, 0, 0],
        confidence: 0.95,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);
    const face = facesStore.getByPhoto('photo-1')[0]!;
    peopleStore.update(person.id, { representativeFaceId: face.id });

    assert.equal(copyAvatarEmbeddingFromFace(person.id, face.id), true);
    assert.equal(persistPersonAvatarFromRepresentativeFace(person.id, face.id), true);

    const updated = peopleStore.get(person.id)!;
    assert.deepEqual(updated.avatarEmbedding, [1, 0, 0]);
  });
});
