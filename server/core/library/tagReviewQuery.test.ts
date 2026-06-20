import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { ensurePhotoRow } from './ensurePhotoRow';
import { getLibraryDb, resetLibraryDbForTests } from './libraryDb';
import { getTagReviewGroupsFromLibrary } from './tagReviewQuery';

function seedPhoto(photoId: string, locationId: string): void {
  ensurePhotoRow(photoId, locationId);
}

function seedAnalysis(photoId: string, options: { isNsfw?: boolean } = {}): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO photo_analysis (photo_id, status, analyzed_at, is_nsfw)
       VALUES (?, 'done', ?, ?)
       ON CONFLICT(photo_id) DO UPDATE SET status = 'done', is_nsfw = excluded.is_nsfw`,
    )
    .run(photoId, Date.now(), options.isNsfw ? 1 : 0);
}

function seedSceneTag(photoId: string, tag: string, score: number): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO scene_tag_scores (photo_id, tag, score) VALUES (?, ?, ?)
       ON CONFLICT(photo_id, tag) DO UPDATE SET score = excluded.score`,
    )
    .run(photoId, tag, score);
}

function seedLlmTag(photoId: string, tag: string): void {
  getLibraryDb()
    .prepare(`INSERT INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'llm')`)
    .run(photoId, tag);
}

function seedUserTag(photoId: string, tag: string): void {
  getLibraryDb()
    .prepare(`INSERT INTO photo_tags (photo_id, tag, kind) VALUES (?, ?, 'user')`)
    .run(photoId, tag.toLowerCase());
}

describe('getTagReviewGroupsFromLibrary', () => {
  let tmpDir: string;

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-tag-review-'));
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

  it('groups scene tags for indexed locations and excludes user tags', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedPhoto('p3', 'loc-b');
    seedAnalysis('p1');
    seedAnalysis('p2');
    seedAnalysis('p3');
    seedSceneTag('p1', 'beach', 0.9);
    seedSceneTag('p2', 'beach', 0.85);
    seedSceneTag('p3', 'beach', 0.95);
    seedUserTag('p2', 'beach');

    const groups = getTagReviewGroupsFromLibrary({ locationIds: ['loc-a'] }, 0.8);
    assert.equal(groups.length, 1);
    assert.equal(groups[0]?.tag, 'beach');
    assert.deepEqual(groups[0]?.photoIds.sort(), ['p1']);
    assert.equal(groups[0]?.photoCount, 1);
  });

  it('includes llm tags and nsfw group when not accepted', () => {
    seedPhoto('p1', 'loc-a');
    seedPhoto('p2', 'loc-a');
    seedPhoto('p3', 'loc-a');
    seedAnalysis('p1');
    seedAnalysis('p2', { isNsfw: true });
    seedAnalysis('p3', { isNsfw: true });
    seedLlmTag('p1', 'sunset');
    seedUserTag('p2', 'nsfw');

    const groups = getTagReviewGroupsFromLibrary({ locationIds: ['loc-a'] }, 0.8);
    const byTag = new Map(groups.map((g) => [g.tag, g]));
    assert.deepEqual(byTag.get('sunset')?.photoIds, ['p1']);
    assert.deepEqual(byTag.get('nsfw')?.photoIds, ['p3']);
  });

  it('returns empty groups when no active locations', () => {
    seedPhoto('p1', 'loc-a');
    seedAnalysis('p1');
    seedSceneTag('p1', 'beach', 0.9);

    const groups = getTagReviewGroupsFromLibrary({ locationIds: [] }, 0.8);
    assert.deepEqual(groups, []);
  });
});
