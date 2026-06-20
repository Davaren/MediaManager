import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { CURRENT_EMBEDDING_VERSION } from '../../src/shared/types';
import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import type { PhotoRecord } from '../../src/shared/types';
import { configurePaths } from './paths';
import { initWritableSqliteBackend } from './sqlite/writableDb';
import { getFacesStore, resetFacesStoreForTests, flushFacesStore } from './ai/facesStore';
import { getPeopleStore, resetPeopleStoreForTests } from './ai/peopleStore';
import { resetLibraryDbForTests } from './library/libraryDb';
import { collectSearchFieldsForRecord } from './searchFields';

const PHOTO: PhotoRecord = {
  id: 'photo-1',
  locationId: 'loc-1',
  path: '/photos/vacation.jpg',
  name: 'vacation.jpg',
  size: 1000,
  mtimeMs: 1,
  kind: 'photo',
};

describe('search index person names', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-search-person-'));
    configurePaths({ userDataDir: tmpDir });
    resetPeopleStoreForTests();
    resetFacesStoreForTests();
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

  it('finds photos by a renamed person after reindexing search fields', () => {
    const peopleStore = getPeopleStore();
    const facesStore = getFacesStore();
    const person = peopleStore.create('Alice');
    facesStore.replaceForPhoto(PHOTO.id, [
      {
        box: { x: 0.2, y: 0.2, w: 0.3, h: 0.3 },
        embedding: [1, 0, 0],
        confidence: 0.95,
        embeddingVersion: CURRENT_EMBEDDING_VERSION,
        personId: person.id,
      },
    ]);

    const metadataStore = { getForSummary: () => null };
    const searchIndex = new PhotoSearchIndex();
    searchIndex.indexPhoto(PHOTO.id, collectSearchFieldsForRecord(PHOTO, metadataStore));

    assert.equal(searchIndex.search([PHOTO.id], 'Alice').has(PHOTO.id), true);
    assert.equal(searchIndex.search([PHOTO.id], 'Alicia').has(PHOTO.id), false);

    peopleStore.update(person.id, { name: 'Alicia' });
    searchIndex.indexPhoto(PHOTO.id, collectSearchFieldsForRecord(PHOTO, metadataStore));

    assert.equal(searchIndex.search([PHOTO.id], 'Alicia').has(PHOTO.id), true);
    assert.equal(searchIndex.search([PHOTO.id], 'Alice').has(PHOTO.id), false);
  });
});
