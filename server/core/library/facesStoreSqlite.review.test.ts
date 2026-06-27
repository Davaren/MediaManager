import assert from 'node:assert/strict';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { configurePaths } from '../paths';
import { initWritableSqliteBackend } from '../sqlite/writableDb';
import { resetLibraryDbForTests } from './libraryDb';
import { resetFacesStoreForTests } from '../ai/facesStore';
import { getFacesStore } from '../ai/facesStore';
import {
  isReviewClusterCandidate,
  reviewFacesLoadOptions,
} from '../ai/reviewFacesLoad';
import { isUsableReferenceFace } from '../ai/personMatching';
import { isFaceEligibleForReview } from '../ai/faceReviewEligibility';
import { embeddingToBlob } from './embeddingCodec';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  FACE_API_EMBEDDING_VERSION,
} from '../../../src/shared/types';
import { getLibraryDb } from './libraryDb';

function insertPhoto(id: string, locationId: string, captureTakenMs: number | null = 0): void {
  getLibraryDb()
    .prepare(
      `INSERT INTO photos (id, location_id, path, name, ext, kind, size, mtime_ms, capture_taken_ms, capture_source, capture_confidence)
       VALUES (?, ?, '', '', 'jpg', 'photo', 0, 0, ?, 'filesystem_min', 'low')`,
    )
    .run(id, locationId, captureTakenMs);
}

function insertFace(params: {
  id: string;
  photoId: string;
  confidence?: number;
  embeddingVersion?: number;
  boxW?: number;
  boxH?: number;
  withEmbedding?: boolean;
  personId?: string;
  reviewSkipped?: boolean;
}): void {
  const embedding = params.withEmbedding !== false ? embeddingToBlob([1, 0, 0]) : null;
  getLibraryDb()
    .prepare(
      `INSERT INTO faces (id, photo_id, person_id, box_x, box_y, box_w, box_h, embedding, confidence,
        embedding_version, review_skipped)
       VALUES (?, ?, ?, 0.3, 0.3, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      params.id,
      params.photoId,
      params.personId ?? null,
      params.boxW ?? 0.2,
      params.boxH ?? 0.2,
      embedding,
      params.confidence ?? 0.9,
      params.embeddingVersion ?? AURAFACE_EMBEDDING_VERSION,
      params.reviewSkipped ? 1 : 0,
    );
}

describe('FacesStoreSqlite review face loading', () => {
  let tmpDir: string;
  const locationId = 'loc-1';
  const options = reviewFacesLoadOptions(AURAFACE_EMBEDDING_VERSION, 'standard');

  beforeEach(async () => {
    await initWritableSqliteBackend();
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-faces-review-'));
    configurePaths({ userDataDir: tmpDir });
    resetLibraryDbForTests();
    resetFacesStoreForTests();
    insertPhoto('photo-1', locationId);
    insertPhoto('photo-2', locationId);
    insertPhoto('photo-other', 'loc-other');
  });

  afterEach(() => {
    resetFacesStoreForTests();
    try {
      fs.rmSync(tmpDir, { recursive: true, force: true });
    } catch {
      /* ignore */
    }
  });

  it('loads cluster candidates with embeddings and singletons without', () => {
    insertFace({ id: 'good', photoId: 'photo-1' });
    insertFace({ id: 'low-conf', photoId: 'photo-1', confidence: 0.2 });
    insertFace({ id: 'stale', photoId: 'photo-2', embeddingVersion: FACE_API_EMBEDDING_VERSION });

    const store = getFacesStore();
    const candidates = store.getReviewClusterCandidates([locationId], options);
    const singletons = store.getReviewSingletonFaces([locationId], options);
    const all = store.getReviewEligibleFaces([locationId], options);

    assert.equal(candidates.length, 1);
    assert.equal(candidates[0]!.id, 'good');
    assert.ok(candidates[0]!.embedding.length > 0);

    assert.equal(singletons.length, 2);
    assert.deepEqual(
      singletons.map((f) => f.id).sort(),
      ['low-conf', 'stale'],
    );
    assert.equal(singletons[0]!.embedding.length, 0);
    assert.equal(singletons[1]!.embedding.length, 0);

    assert.equal(all.length, 3);
    assert.equal(store.countReviewEligibleFaces([locationId]), 3);
  });

  it('matches isReviewClusterCandidate and isUsableReferenceFace for each loaded face', () => {
    insertFace({ id: 'good', photoId: 'photo-1' });
    insertFace({ id: 'tiny', photoId: 'photo-1', boxW: 0.01, boxH: 0.01 });
    insertFace({ id: 'cloud', photoId: 'photo-2', embeddingVersion: CLOUD_FACE_EMBEDDING_VERSION });
    insertFace({ id: 'empty', photoId: 'photo-2', withEmbedding: false });

    const store = getFacesStore();
    const candidates = store.getReviewClusterCandidates([locationId], options);
    const singletons = store.getReviewSingletonFaces([locationId], options);

    for (const face of candidates) {
      assert.equal(isReviewClusterCandidate(face, options), true);
      assert.equal(isUsableReferenceFace(face, options.embeddingVersion), true);
      assert.equal(isFaceEligibleForReview(face, () => true), true);
    }
    for (const face of singletons) {
      assert.equal(isReviewClusterCandidate(face, options), false);
      assert.equal(isUsableReferenceFace(face, options.embeddingVersion), false);
      assert.equal(isFaceEligibleForReview(face, () => true), true);
    }
  });

  it('excludes assigned, skipped, and out-of-scope faces', () => {
    insertFace({ id: 'open', photoId: 'photo-1' });
    insertFace({ id: 'assigned', photoId: 'photo-1', personId: 'person-1' });
    insertFace({ id: 'skipped', photoId: 'photo-1', reviewSkipped: true });
    insertFace({ id: 'other-loc', photoId: 'photo-other' });

    const store = getFacesStore();
    assert.equal(store.countReviewEligibleFaces([locationId]), 1);
    assert.deepEqual(
      store.getReviewEligibleFaces([locationId], options).map((f) => f.id),
      ['open'],
    );
  });

  it('loads all eligible faces as singletons when cloud tier skips clustering', () => {
    insertFace({ id: 'f1', photoId: 'photo-1' });
    insertFace({ id: 'f2', photoId: 'photo-2' });
    const cloudOptions = reviewFacesLoadOptions(CLOUD_FACE_EMBEDDING_VERSION, 'cloud');

    const store = getFacesStore();
    assert.equal(store.getReviewClusterCandidates([locationId], cloudOptions).length, 0);
    const singletons = store.getReviewSingletonFaces([locationId], cloudOptions);
    assert.equal(singletons.length, 2);
    assert.ok(singletons.every((f) => f.embedding.length === 0));
  });

  it('returns cluster candidates newest photo first, then by face quality', () => {
    insertPhoto('photo-old', locationId, 1_000);
    insertPhoto('photo-new', locationId, 3_000);
    insertFace({ id: 'old-face', photoId: 'photo-old', confidence: 0.95, boxW: 0.3, boxH: 0.3 });
    insertFace({ id: 'new-face', photoId: 'photo-new', confidence: 0.7, boxW: 0.2, boxH: 0.2 });
    insertFace({
      id: 'new-high-quality',
      photoId: 'photo-new',
      confidence: 0.95,
      boxW: 0.25,
      boxH: 0.25,
    });

    const store = getFacesStore();
    const candidates = store.getReviewClusterCandidates([locationId], options);
    assert.deepEqual(
      candidates.map((f) => f.id),
      ['new-high-quality', 'new-face', 'old-face'],
    );
  });

  it('scopes assigned faces to active locations with optional embedding version', () => {
    insertPhoto('photo-3', locationId);
    insertPhoto('photo-4', 'loc-other');
    insertFace({ id: 'assigned-local', photoId: 'photo-3', personId: 'p1' });
    insertFace({
      id: 'assigned-stale',
      photoId: 'photo-3',
      personId: 'p1',
      embeddingVersion: FACE_API_EMBEDDING_VERSION,
    });
    insertFace({ id: 'assigned-remote', photoId: 'photo-4', personId: 'p1' });

    const store = getFacesStore();
    const scoped = store.getAssignedFacesForLocations([locationId], AURAFACE_EMBEDDING_VERSION);
    assert.deepEqual(scoped.map((f) => f.id), ['assigned-local']);
  });
});
