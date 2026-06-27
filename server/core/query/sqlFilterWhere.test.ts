import assert from 'node:assert/strict';
import * as crypto from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { ensurePhotoRow } from '../library/ensurePhotoRow';
import { getLibraryDb, resetLibraryDbForTests } from '../library/libraryDb';
import { queryPhotoIdsCount } from './sqlQueryPlanner';
import type { PlannerBuildDeps } from './queryPlanner';
import type { QueryFilterIndex } from './queryFilterIndex';

function mockFilterIndex(): QueryFilterIndex {
  const empty = () => new Set<string>();
  return {
    revision: 0,
    getPhotosWithAssignedPeopleCount: empty,
    getPhotosForPersonFilter: empty,
    getPhotosForTags: empty,
    getPhotosForCaptionSearch: empty,
    getPhotosInRatingRange: empty,
    getPhotosWithFaces: empty,
    getPhotosInDateRange: empty,
    getPhotosWithGeo: empty,
    getPhotosByPlaceIds: empty,
    getPhotosMatchingPlaceSearch: empty,
    getPhotosInGeoBounds: empty,
    getDateTakenMs: () => undefined,
    indexPhoto: () => {},
    removePhoto: () => {},
  };
}

function deps(activeIds: string[]): PlannerBuildDeps {
  return {
    index: {
      get: () => undefined,
      forEachByLocation: () => {},
      getRevision: () => 0,
      all: () => [],
    } as PlannerBuildDeps['index'],
    metadataStore: {} as PlannerBuildDeps['metadataStore'],
    activeLocationIds: new Set(activeIds),
    hideLivePhotoCompanions: false,
    searchIndex: { revision: 0, search: () => new Set() },
    filterIndex: mockFilterIndex(),
  };
}

function seedPhoto(
  photoId: string,
  locationId: string,
  extra: { assignedPeopleCount?: number; gps?: boolean } = {},
): void {
  ensurePhotoRow(photoId, locationId);
  if (extra.assignedPeopleCount !== undefined) {
    getLibraryDb()
      .prepare('UPDATE photos SET assigned_people_count = ? WHERE id = ?')
      .run(extra.assignedPeopleCount, photoId);
  }
  if (extra.gps) {
    getLibraryDb()
      .prepare('UPDATE photos SET gps_latitude = ?, gps_longitude = ? WHERE id = ?')
      .run(48.85, 2.35, photoId);
  }
}

function seedFace(photoId: string, personId: string, faceId = crypto.randomUUID()): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO faces (id, photo_id, person_id, box_x, box_y, box_w, box_h, confidence)
       VALUES (?, ?, ?, 0, 0, 1, 1, 0.9)`,
    )
    .run(faceId, photoId, personId);
}

function seedTag(photoId: string, tag: string, kind = 'user'): void {
  getLibraryDb()
    .prepare(`INSERT INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, ?)`)
    .run(photoId, tag, kind);
}

function seedNsfwAnalysisOnly(photoId: string): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO photo_analysis (photo_id, status, is_nsfw) VALUES (?, 'done', 1)
       ON CONFLICT(photo_id) DO UPDATE SET is_nsfw = 1, nsfw_dismissed = 0`,
    )
    .run(photoId);
}

function seedNsfw(photoId: string): void {
  seedNsfwAnalysisOnly(photoId);
  seedTag(photoId, 'nsfw', 'llm');
}

describe('sqlFilterWhere via queryPhotoIdsCount', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-sql-filter-'));
    configurePaths({ userDataDir: tmpDir });
    resetLibraryDbForTests();
    getLibraryDb();
  });

  afterEach(() => {
    resetLibraryDbForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* Windows may briefly retain SQLite file handles after close */
    }
  });

  it('counts by assigned people count', () => {
    seedPhoto('p1', 'loc-a', { assignedPeopleCount: 1 });
    seedPhoto('p2', 'loc-a', { assignedPeopleCount: 2 });
    seedPhoto('p3', 'loc-a', { assignedPeopleCount: 1 });
    const count = queryPhotoIdsCount({ locationIds: ['loc-a'], mappedPeopleCount: 1 }, deps(['loc-a']));
    assert.equal(count, 2);
  });

  it('counts person filter any/all', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedPhoto('p3', 'loc-a');
    seedFace('p1', 'person-a');
    seedFace('p2', 'person-a');
    seedFace('p2', 'person-b');
    seedFace('p3', 'person-b');

    assert.equal(
      queryPhotoIdsCount({ locationIds: ['loc-a'], personIds: ['person-a'] }, deps(['loc-a'])),
      2,
    );
    assert.equal(
      queryPhotoIdsCount(
        { locationIds: ['loc-a'], personIds: ['person-a', 'person-b'], personMatch: 'all' },
        deps(['loc-a']),
      ),
      1,
    );
  });

  it('counts tag filter', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedTag('p1', 'beach');
    seedTag('p2', 'sunset');
    assert.equal(
      queryPhotoIdsCount({ locationIds: ['loc-a'], tags: ['beach'] }, deps(['loc-a'])),
      1,
    );
  });

  it('excludes nsfw when hideNsfw is set', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedNsfw('p2');
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'] }, deps(['loc-a'])), 2);
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'], hideNsfw: true }, deps(['loc-a'])), 1);
  });

  it('excludes analysis-only nsfw when hideNsfw is set', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedNsfwAnalysisOnly('p2');
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'], hideNsfw: true }, deps(['loc-a'])), 1);
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'], nsfwOnly: true }, deps(['loc-a'])), 1);
  });

  it('counts hasGeo filter', () => {
    seedPhoto('p1', 'loc-a', { gps: true });
    seedPhoto('p2', 'loc-a');
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'], hasGeo: true }, deps(['loc-a'])), 1);
  });

  it('counts hasFaces filter', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedFace('p1', 'person-a');
    assert.equal(queryPhotoIdsCount({ locationIds: ['loc-a'], hasFaces: true }, deps(['loc-a'])), 1);
  });
});
