import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, Person } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import { collectAutoAssignMatches } from './autoAssignPass';
import {
  buildPersonProfiles,
  l2Normalize,
  MIN_MATCH_RATIO_AUTO_ASSIGN,
} from './personMatching';

const MATCH_BOX = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };

function makeFace(
  id: string,
  embedding: number[],
  overrides: Partial<FaceRecord> = {},
): FaceRecord {
  return {
    id,
    photoId: `photo-${id}`,
    box: MATCH_BOX,
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...overrides,
  };
}

function makePerson(id: string, name: string, representativeFaceId?: string): Person {
  return {
    id,
    name,
    createdAt: 0,
    ...(representativeFaceId ? { representativeFaceId } : {}),
  };
}

const AUTO_ASSIGN_OPTIONS = {
  minScore: 0.55,
  minMargin: 0.18,
  minMatchRatio: MIN_MATCH_RATIO_AUTO_ASSIGN,
  requireCohesionGate: true,
};

describe('autoAssignPass', () => {
  it('assigns eligible unassigned faces when match passes auto-assign gates', () => {
    const aliceVec = l2Normalize([1, 0, 0]);
    const referenceFaces = [makeFace('ref-alice', aliceVec, { personId: 'alice' })];
    const people = [makePerson('alice', 'Alice', 'ref-alice')];
    const buildProfiles = () => buildPersonProfiles(referenceFaces, people);

    const unassigned = makeFace('u1', l2Normalize([0.98, 0.02, 0]));
    const matches = collectAutoAssignMatches(
      [unassigned],
      () => buildProfiles(),
      { ...AUTO_ASSIGN_OPTIONS, minMargin: 0, requireCohesionGate: false },
      (f) => !f.personId && !f.reviewSkipped,
    );

    assert.deepEqual(matches.get('alice'), ['u1']);
  });

  it('skips reviewSkipped, assigned, and empty-embedding faces', () => {
    const aliceVec = l2Normalize([1, 0, 0]);
    const referenceFaces = [makeFace('ref-alice', aliceVec, { personId: 'alice' })];
    const people = [makePerson('alice', 'Alice', 'ref-alice')];
    const buildProfiles = () => buildPersonProfiles(referenceFaces, people);

    const faces = [
      makeFace('assigned', aliceVec, { personId: 'bob' }),
      makeFace('skipped', aliceVec, { reviewSkipped: true }),
      makeFace('empty', [], {}),
      makeFace('eligible', l2Normalize([0.98, 0.02, 0])),
    ];

    const matches = collectAutoAssignMatches(
      faces,
      () => buildProfiles(),
      { ...AUTO_ASSIGN_OPTIONS, minMargin: 0, requireCohesionGate: false },
      (f) => !f.personId && !f.reviewSkipped,
    );

    assert.deepEqual(matches.get('alice'), ['eligible']);
    assert.equal(matches.size, 1);
  });

  it('skips when score or margin is too low', () => {
    const aliceVec = l2Normalize([1, 0, 0]);
    const bobVec = l2Normalize([0, 1, 0]);
    const referenceFaces = [
      makeFace('ref-alice', aliceVec, { personId: 'alice' }),
      makeFace('ref-bob', bobVec, { personId: 'bob' }),
    ];
    const people = [
      makePerson('alice', 'Alice', 'ref-alice'),
      makePerson('bob', 'Bob', 'ref-bob'),
    ];
    const buildProfiles = () => buildPersonProfiles(referenceFaces, people);

    const weakMatch = makeFace('u1', l2Normalize([0.3, 0.3, 0.9]));

    const strict = collectAutoAssignMatches(
      [weakMatch],
      () => buildProfiles(),
      AUTO_ASSIGN_OPTIONS,
      (f) => !f.personId && !f.reviewSkipped,
    );
    assert.equal(strict.size, 0);

    const loose = collectAutoAssignMatches(
      [makeFace('u2', l2Normalize([0.98, 0.02, 0]))],
      () => buildProfiles(),
      { ...AUTO_ASSIGN_OPTIONS, minMargin: 0, requireCohesionGate: false },
      (f) => !f.personId && !f.reviewSkipped,
    );
    assert.deepEqual(loose.get('alice'), ['u2']);
  });

  it('reports scan progress for eligible faces', async () => {
    const aliceVec = l2Normalize([1, 0, 0]);
    const referenceFaces = [makeFace('ref-alice', aliceVec, { personId: 'alice' })];
    const people = [makePerson('alice', 'Alice', 'ref-alice')];
    const buildProfiles = () => buildPersonProfiles(referenceFaces, people);
    const isEligible = (f: FaceRecord) => !f.personId && !f.reviewSkipped;

    const faces = [
      makeFace('assigned', aliceVec, { personId: 'bob' }),
      makeFace('skipped', aliceVec, { reviewSkipped: true }),
      makeFace('empty', [], {}),
      makeFace('eligible', l2Normalize([0.98, 0.02, 0])),
    ];

    const progressUpdates: Array<{ done: number; total: number }> = [];
    await collectAutoAssignMatches(
      faces,
      () => buildProfiles(),
      { ...AUTO_ASSIGN_OPTIONS, minMargin: 0, requireCohesionGate: false },
      isEligible,
      (done, total) => {
        progressUpdates.push({ done, total });
      },
    );

    assert.deepEqual(progressUpdates, [
      { done: 0, total: 2 },
      { done: 2, total: 2 },
    ]);
  });

  it('reports intermediate scan progress every 50 eligible faces', async () => {
    const aliceVec = l2Normalize([1, 0, 0]);
    const referenceFaces = [makeFace('ref-alice', aliceVec, { personId: 'alice' })];
    const people = [makePerson('alice', 'Alice', 'ref-alice')];
    const buildProfiles = () => buildPersonProfiles(referenceFaces, people);
    const isEligible = (f: FaceRecord) => !f.personId && !f.reviewSkipped;

    const faces = Array.from({ length: 51 }, (_, index) =>
      makeFace(`face-${index}`, l2Normalize([0.98, 0.02, 0])),
    );

    const progressUpdates: Array<{ done: number; total: number }> = [];
    await collectAutoAssignMatches(
      faces,
      () => buildProfiles(),
      { ...AUTO_ASSIGN_OPTIONS, minMargin: 0, requireCohesionGate: false },
      isEligible,
      (done, total) => {
        progressUpdates.push({ done, total });
      },
    );

    assert.deepEqual(progressUpdates, [
      { done: 0, total: 51 },
      { done: 50, total: 51 },
      { done: 51, total: 51 },
    ]);
  });
});
