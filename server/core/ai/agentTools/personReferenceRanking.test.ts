import assert from 'node:assert/strict';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CURRENT_EMBEDDING_VERSION } from '../../../../src/shared/types.js';
import { initWritableSqliteBackend } from '../../sqlite/writableDb.js';
import { resetLibraryDbForTests } from '../../library/libraryDb.js';
import { getFacesStore, resetFacesStoreForTests, flushFacesStore } from '../facesStore.js';
import { getPeopleStore, resetPeopleStoreForTests } from '../peopleStore.js';
import { rankReferencePhotoIdsForPerson } from './personReference.js';

describe('personReferenceRanking', () => {
  beforeEach(async () => {
    await initWritableSqliteBackend();
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
  });

  afterEach(async () => {
    await flushFacesStore();
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
    resetLibraryDbForTests();
  });

  it('prefers solo-face photos over group shots', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Alice');

    facesStore.replaceForPhoto('solo', [
      {
        box: { x: 0.3, y: 0.2, w: 0.2, h: 0.25 },
        embedding: [1, 0, 0],
        confidence: 0.95,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);
    facesStore.replaceForPhoto('group', [
      {
        box: { x: 0.3, y: 0.2, w: 0.2, h: 0.25 },
        embedding: [1, 0, 0],
        confidence: 0.95,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
      {
        box: { x: 0.6, y: 0.2, w: 0.15, h: 0.2 },
        embedding: [0, 1, 0],
        confidence: 0.9,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
      },
    ]);

    const ranked = rankReferencePhotoIdsForPerson(['group', 'solo'], person.id, 2);
    assert.deepEqual(ranked.photoIds, ['solo', 'group']);
    assert.deepEqual(ranked.dropped, []);
  });

  it('drops photos without a face for the person', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Bob');

    facesStore.replaceForPhoto('has-face', [
      {
        box: { x: 0.3, y: 0.2, w: 0.2, h: 0.25 },
        embedding: [1, 0, 0],
        confidence: 0.9,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);
    facesStore.replaceForPhoto('no-face', [
      {
        box: { x: 0.3, y: 0.2, w: 0.2, h: 0.25 },
        embedding: [0, 1, 0],
        confidence: 0.9,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: 'other-person',
      },
    ]);

    const ranked = rankReferencePhotoIdsForPerson(['no-face', 'has-face'], person.id, 2);
    assert.deepEqual(ranked.photoIds, ['has-face']);
    assert.deepEqual(ranked.dropped, ['no-face']);
  });
});
