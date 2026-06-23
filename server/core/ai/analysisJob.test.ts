import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, PhotoRecord } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { runOrderedPipeline } from '../../../src/shared/orderedPipeline';
import {
  buildAutoAssignProfiles,
  findBestPersonMatchWithMargin,
  l2Normalize,
} from './personMatching';
import {
  effectiveAnalyzeConcurrency,
  mergeReferenceFacesAfterPhotoStore,
  orderAnalyzeCandidates,
} from './analysisJob';
import { resolveAnalysisSteps } from '../../../src/shared/analysisSteps';
import { DEFAULT_AI_SETTINGS } from '../../../src/shared/types';

const MATCH_BOX = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };

function photo(id: string, dateMs: number): PhotoRecord {
  return {
    id,
    path: `/p/${id}`,
    locationId: 'loc',
    name: id,
    ext: '.jpg',
    kind: 'photo',
    size: 100,
    mtimeMs: dateMs,
    effectiveDateTakenMs: dateMs,
  };
}

function makeFace(id: string, photoId: string, embedding: number[], personId?: string): FaceRecord {
  return {
    id,
    photoId,
    box: MATCH_BOX,
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...(personId ? { personId } : {}),
  };
}

describe('orderAnalyzeCandidates', () => {
  it('sorts newest first for library/location runs', () => {
    const ordered = orderAnalyzeCandidates(
      [photo('old', 1000), photo('new', 3000), photo('mid', 2000)],
      false,
    );
    assert.deepEqual(
      ordered.map((p) => p.id),
      ['new', 'mid', 'old'],
    );
  });

  it('preserves caller order for explicit photoIds selection', () => {
    const input = [photo('first', 1000), photo('second', 3000)];
    const ordered = orderAnalyzeCandidates(input, true);
    assert.deepEqual(
      ordered.map((p) => p.id),
      ['first', 'second'],
    );
  });
});

describe('mergeReferenceFacesAfterPhotoStore', () => {
  it('adds confirmed auto-assigned faces so later photos can match against them', () => {
    const aliceId = 'person-alice';
    const confirmed = new Set([aliceId]);
    const seed = makeFace('ref-1', 'photo-seed', [1, 0, 0], aliceId);
    const newlyAssigned = makeFace('face-new', 'photo-new', [0.98, 0.02, 0], aliceId);

    const first = mergeReferenceFacesAfterPhotoStore([seed], 'photo-new', [newlyAssigned], confirmed);
    assert.equal(first.referenceFaces.length, 2);
    assert.ok(first.profilesCacheInvalidated);

    const query = l2Normalize([0.97, 0.03, 0]);
    const peopleStore = {
      getAll: () => [{ id: aliceId, name: 'Alice', createdAt: 0, isPlaceholder: false }],
      get: (id: string) =>
        id === aliceId ? { id: aliceId, name: 'Alice', createdAt: 0 } : undefined,
    };
    const profiles = buildAutoAssignProfiles(peopleStore as never, {
      forEmbeddingVersion: CURRENT_EMBEDDING_VERSION,
      queryEmbeddingLength: query.length,
      referenceFaces: first.referenceFaces,
    });
    const match = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.5,
      minMargin: 0,
      minMatchRatio: 1,
    });
    assert.ok(match);
    assert.equal(match.personId, aliceId);
  });

  it('replaces prior reference faces for the same photo on re-analyze', () => {
    const aliceId = 'person-alice';
    const confirmed = new Set([aliceId]);
    const oldOnPhoto = makeFace('old', 'photo-a', [1, 0, 0], aliceId);
    const updatedOnPhoto = makeFace('new', 'photo-a', [0, 1, 0], aliceId);

    const result = mergeReferenceFacesAfterPhotoStore(
      [oldOnPhoto],
      'photo-a',
      [updatedOnPhoto],
      confirmed,
    );
    assert.deepEqual(
      result.referenceFaces.map((f) => f.id),
      ['new'],
    );
  });
});

describe('ordered store with referenceFaces growth', () => {
  it('stores in order so photo 2 sees photo 1 reference gallery updates', async () => {
    const aliceId = 'person-alice';
    const confirmed = new Set([aliceId]);
    let referenceFaces = [makeFace('seed', 'photo-seed', [1, 0, 0], aliceId)];
    const storeLog: string[] = [];

    const photos = [photo('photo-1', 3000), photo('photo-2', 1000)];
    const embeddings = [
      l2Normalize([0.99, 0.01, 0]),
      l2Normalize([0.97, 0.03, 0]),
    ];

    await runOrderedPipeline(
      photos,
      2,
      async (item, index) => {
        await new Promise((r) => setTimeout(r, index === 0 ? 20 : 5));
        return { photo: item, embedding: embeddings[index]! };
      },
      async (result, index) => {
        const assigned = makeFace(
          `face-${index}`,
          result.photo.id,
          result.embedding,
          aliceId,
        );
        const update = mergeReferenceFacesAfterPhotoStore(
          referenceFaces,
          result.photo.id,
          [assigned],
          confirmed,
        );
        referenceFaces = update.referenceFaces;
        storeLog.push(result.photo.id);
      },
    );

    assert.deepEqual(storeLog, ['photo-1', 'photo-2']);
    assert.equal(referenceFaces.length, 3);

    const secondQuery = embeddings[1]!;
    const peopleStore = {
      getAll: () => [{ id: aliceId, name: 'Alice', createdAt: 0, isPlaceholder: false }],
      get: (id: string) =>
        id === aliceId ? { id: aliceId, name: 'Alice', createdAt: 0 } : undefined,
    };
    const profilesAfterBoth = buildAutoAssignProfiles(peopleStore as never, {
      forEmbeddingVersion: CURRENT_EMBEDDING_VERSION,
      queryEmbeddingLength: secondQuery.length,
      referenceFaces,
    });
    const match = findBestPersonMatchWithMargin(secondQuery, profilesAfterBoth, {
      minScore: 0.5,
      minMargin: 0,
      minMatchRatio: 1,
    });
    assert.ok(match);
    assert.equal(match.personId, aliceId);
  });
});

describe('effectiveAnalyzeConcurrency', () => {
  const faceOnlySteps = {
    faceDetection: true,
    faceEmbeddings: true,
    sceneTags: false,
    captions: false,
  };

  it('caps parallel analyze at 2 under memory pressure when auto-assign is enabled', () => {
    const ai = { ...DEFAULT_AI_SETTINGS, faceAutoAssignEnabled: true, faceTier: 'enhanced' as const };
    const concurrency = effectiveAnalyzeConcurrency(faceOnlySteps, ai, 4, {
      totalRamGb: 16,
      freeRamGb: 2,
      cpuCount: 8,
      loadAvg1: 0,
      platform: 'win32',
    });
    assert.equal(concurrency, 2);
  });

  it('does not cap when memory is healthy', () => {
    const ai = { ...DEFAULT_AI_SETTINGS, faceAutoAssignEnabled: true, faceTier: 'enhanced' as const };
    const concurrency = effectiveAnalyzeConcurrency(faceOnlySteps, ai, 4, {
      totalRamGb: 32,
      freeRamGb: 16,
      cpuCount: 8,
      loadAvg1: 0,
      platform: 'win32',
    });
    assert.equal(concurrency, 4);
  });

  it('forces concurrency 1 when face, scene, and NSFW all run', () => {
    const ai = {
      ...DEFAULT_AI_SETTINGS,
      faceAutoAssignEnabled: true,
      faceTier: 'enhanced' as const,
      nsfwCheckEnabled: true,
    };
    const steps = resolveAnalysisSteps(ai, { useCaptions: false });
    const concurrency = effectiveAnalyzeConcurrency(steps, ai, 4);
    assert.equal(concurrency, 1);
  });
});
