import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, FaceReviewItem, Person } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import {
  buildTopMatches,
  cosineSimilarity,
  l2Normalize,
  type PersonProfile,
} from './personMatching';
import {
  patchReviewItemsAfterAssignment,
  rebuildPersonProfile,
  recomputeReviewStats,
  updatePersonProfiles,
} from './reviewQueueIncremental';

const MATCH_OPTIONS = { minScore: 0.45, minMargin: 0.1 };

function makeFace(id: string, embedding: number[], personId?: string, reviewSkipped?: boolean): FaceRecord {
  return {
    id,
    photoId: `photo-${id}`,
    box: { x: 0.3, y: 0.3, w: 0.2, h: 0.2 },
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...(personId ? { personId } : {}),
    ...(reviewSkipped ? { reviewSkipped: true } : {}),
  };
}

function makeReviewItem(id: string, faceIds: string[], representativeFaceId: string): FaceReviewItem {
  return {
    id,
    kind: 'unassigned',
    faceIds,
    photoIds: faceIds.map((fid) => `photo-${fid}`),
    representativeFaceId,
    sampleFaceIds: [representativeFaceId],
    topMatches: [],
  };
}

describe('reviewQueueIncremental', () => {
  it('removes a whole cluster when all faces are assigned', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0.95, 0.05, 0])],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2'], 'f1')];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f1', 'f2']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
    );

    assert.deepEqual(result.removedIds, ['cluster-a']);
    assert.equal(result.items.length, 0);
    assert.equal(result.partialStructuralChange, false);
  });

  it('shrinks a cluster on partial assign and re-scores remaining faces', () => {
    const base = [1, 0, 0];
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', base)],
      ['f2', makeFace('f2', [0.92, 0.08, 0])],
      ['f3', makeFace('f3', [0.9, 0.1, 0])],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2', 'f3'], 'f1')];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f1']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
    );

    assert.equal(result.removedIds.length, 0);
    assert.equal(result.items.length, 1);
    assert.equal(result.items[0].faceIds.length, 2);
    assert.ok(result.items[0].faceIds.includes('f2'));
    assert.ok(result.items[0].faceIds.includes('f3'));
    assert.equal(result.partialStructuralChange, true);
  });

  it('adds a confirmed person profile and improves match scores for similar clusters', () => {
    const personId = 'person-1';
    const person: Person = { id: personId, name: 'Alice', createdAt: 1 };
    const reference = makeFace('ref', [1, 0, 0], personId);
    const unknown = makeFace('u1', [0.98, 0.02, 0]);
    const profile = rebuildPersonProfile(personId, [reference], [person])!;
    const items = [makeReviewItem('cluster-a', ['u1'], 'u1')];

    const withoutProfile = patchReviewItemsAfterAssignment(
      items,
      new Set<string>(),
      (id) => (id === 'u1' ? unknown : undefined),
      [],
      MATCH_OPTIONS,
      (faceIds) => faceIds,
    );
    assert.equal(withoutProfile.items[0].topMatches.length, 0);

    const withProfile = patchReviewItemsAfterAssignment(
      items,
      new Set<string>(),
      (id) => (id === 'u1' ? unknown : undefined),
      [profile],
      MATCH_OPTIONS,
      (faceIds) => faceIds,
    );
    assert.equal(withProfile.items[0].topMatches[0]?.personId, personId);
    assert.ok((withProfile.items[0].topMatches[0]?.score ?? 0) > 0.9);
  });

  it('excludes placeholder people from rebuilt profiles', () => {
    const placeholder: Person = {
      id: 'ph-1',
      name: 'Person 1',
      createdAt: 1,
      isPlaceholder: true,
    };
    const face = makeFace('f1', [1, 0, 0], 'ph-1');
    assert.equal(rebuildPersonProfile('ph-1', [face], [placeholder]), null);
  });

  it('updates cached profiles for affected people only', () => {
    const alice: Person = { id: 'a', name: 'Alice', createdAt: 1 };
    const bob: Person = { id: 'b', name: 'Bob', createdAt: 1 };
    const aliceFace = makeFace('af', [1, 0, 0], 'a');
    const bobFace = makeFace('bf', [0, 1, 0], 'b');
    const initialProfiles: PersonProfile[] = [
      {
        personId: 'b',
        personName: 'Bob',
        embedding: bobFace.embedding,
        referenceEmbeddings: [bobFace.embedding],
      },
    ];

    const next = updatePersonProfiles(initialProfiles, ['a'], [aliceFace, bobFace], [alice, bob]);
    assert.equal(next.length, 2);
    assert.ok(next.some((p) => p.personId === 'a'));
    assert.ok(cosineSimilarity(next.find((p) => p.personId === 'a')!.embedding, aliceFace.embedding) > 0.99);
  });

  it('recomputes review stats from patched items', () => {
    const allFaces = [
      makeFace('a1', [1, 0, 0]),
      makeFace('a2', [0, 1, 0], 'person-1'),
    ];
    const items: FaceReviewItem[] = [
      { ...makeReviewItem('c1', ['a1'], 'a1'), kind: 'suggested_match', topMatches: [] },
    ];
    const stats = recomputeReviewStats(1, items, [{ tag: 'outdoor', photoIds: ['p1'], photoCount: 1 }], 2);
    assert.equal(stats.unassignedFaces, 1);
    assert.equal(stats.suggestedMatches, 1);
    assert.equal(stats.pendingTags, 1);
    assert.equal(stats.placeholderCount, 2);
  });

  it('recomputes review stats from precomputed unassigned count', () => {
    const stats = recomputeReviewStats(1, [], [], 0);
    assert.equal(stats.unassignedFaces, 1);
  });

  it('buildTopMatches reflects profile quality used by incremental patch', () => {
    const query = l2Normalize([0.97, 0.03, 0]);
    const profile: PersonProfile = {
      personId: 'p1',
      personName: 'Test',
      embedding: l2Normalize([1, 0, 0]),
      referenceEmbeddings: [l2Normalize([1, 0, 0])],
    };
    const matches = buildTopMatches(query, [profile], MATCH_OPTIONS);
    assert.equal(matches[0]?.personId, 'p1');
    assert.ok(matches[0]?.score > 0.9);
  });

  it('spawns singleton review items for excluded unassigned faces', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0, 0, 1])],
      ['f3', makeFace('f3', [0.95, 0.05, 0])],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2', 'f3'], 'f1')];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f2']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
      { spawnSingletons: true },
    );

    assert.equal(result.items.length, 2);
    assert.equal(result.items[0].faceIds.length, 2);
    assert.deepEqual(result.items[1].faceIds, ['f2']);
    assert.equal(result.partialStructuralChange, true);
  });

  it('does not spawn singletons for review-skipped faces', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0, 0, 1])],
      ['f3', makeFace('f3', [0.95, 0.05, 0], undefined, true)],
    ]);
    const items = [makeReviewItem('cluster-a', ['f1', 'f2', 'f3'], 'f1')];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f3']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
      { spawnSingletons: true },
    );

    assert.equal(result.items.length, 1);
    assert.deepEqual(result.items[0].faceIds, ['f1', 'f2']);
    assert.ok(!result.items.some((item) => item.faceIds.includes('f3')));
  });

  it('preserves cluster order after removing a middle cluster', () => {
    const faces = new Map<string, FaceRecord>([
      ['f1', makeFace('f1', [1, 0, 0])],
      ['f2', makeFace('f2', [0, 1, 0])],
      ['f3', makeFace('f3', [0, 0, 1])],
    ]);
    const items = [
      makeReviewItem('cluster-a', ['f1'], 'f1'),
      makeReviewItem('cluster-b', ['f2'], 'f2'),
      makeReviewItem('cluster-c', ['f3'], 'f3'),
    ];

    const result = patchReviewItemsAfterAssignment(
      items,
      new Set(['f2']),
      (id) => faces.get(id),
      [],
      MATCH_OPTIONS,
      (faceIds, preferredId) => [preferredId ?? faceIds[0]],
    );

    assert.deepEqual(result.removedIds, ['cluster-b']);
    assert.deepEqual(
      result.items.map((item) => item.id),
      ['cluster-a', 'cluster-c'],
    );
  });

  it('uses unassigned face count passed to recomputeReviewStats', () => {
    const stats = recomputeReviewStats(1, [], [], 0);
    assert.equal(stats.unassignedFaces, 1);
  });
});
