import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { FaceRecord, Person } from '../../../src/shared/types';
import { CURRENT_EMBEDDING_VERSION } from '../../../src/shared/types';
import {
  buildPersonProfiles,
  buildTopMatches,
  COHESION_GATE_FACTOR,
  computePersonCohesion,
  cosineSimilarity,
  findBestPersonMatchWithMargin,
  l2Normalize,
  MIN_MATCH_RATIO_AUTO_ASSIGN,
  REVIEW_TOP_MATCH_LIMIT,
  scoreAgainstProfile,
  type PersonProfile,
} from './personMatching';

const MATCH_BOX = { x: 0.3, y: 0.3, w: 0.2, h: 0.2 };

function makeFace(
  id: string,
  embedding: number[],
  personId?: string,
  overrides: Partial<FaceRecord> = {},
): FaceRecord {
  return {
    id,
    photoId: `photo-${id}`,
    box: MATCH_BOX,
    embedding: l2Normalize(embedding),
    confidence: 0.9,
    embeddingVersion: CURRENT_EMBEDDING_VERSION,
    ...(personId ? { personId } : {}),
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

describe('personMatching', () => {
  it('scores with best-of-gallery max similarity', () => {
    const personVec = l2Normalize([1, 0, 0]);
    const outlierVec = l2Normalize([0.55, 0.84, 0]);
    const query = l2Normalize([0.58, 0.81, 0]);

    const profile: PersonProfile = {
      personId: 'alice',
      personName: 'Alice',
      embedding: personVec,
      referenceEmbeddings: [personVec, personVec, personVec, outlierVec],
    };

    const score = scoreAgainstProfile(query, profile);
    const maxOnly = Math.max(
      ...profile.referenceEmbeddings.map((ref) => cosineSimilarity(query, ref)),
    );

    assert.equal(score, maxOnly);
    assert.ok(score > 0.8);
  });

  it('matches nearly identical face when best reference is outside diverse gallery cap', () => {
    const base = l2Normalize([1, 0, 0]);
    const nearMatch = l2Normalize([0.97, 0.24, 0]);
    const query = l2Normalize([0.96, 0.26, 0]);
    const diverse: number[][] = [];
    for (let i = 0; i < 10; i++) {
      diverse.push(l2Normalize([0, 1, 0].map((v, j) => (j === 0 ? 0.1 * i : v)) as [number, number, number]));
    }

    const faces = [
      makeFace('best', nearMatch, 'alice'),
      ...diverse.map((emb, i) => makeFace(`d-${i}`, emb, 'alice')),
    ];
    const people = [makePerson('alice', 'Alice', 'best')];
    const profiles = buildPersonProfiles(faces, people);

    const match = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.5,
      minMargin: 0,
      minMatchRatio: 1,
    });
    assert.ok(match);
    assert.equal(match.personId, 'alice');
    assert.ok(match.score > 0.9);
  });

  it('cohesion gate blocks cross-person match between similar profiles', () => {
    const aliceBase = l2Normalize([1, 0, 0]);
    const bobBase = l2Normalize([0.92, 0.38, 0]);
    const query = l2Normalize([0.9, 0.43, 0]);

    const aliceFaces = [
      makeFace('a1', aliceBase, 'alice'),
      makeFace('a2', l2Normalize([0.98, 0.02, 0]), 'alice'),
      makeFace('a3', l2Normalize([0.96, 0.04, 0]), 'alice'),
    ];
    const bobFaces = [
      makeFace('b1', bobBase, 'bob'),
      makeFace('b2', l2Normalize([0.9, 0.4, 0]), 'bob'),
      makeFace('b3', l2Normalize([0.88, 0.42, 0]), 'bob'),
    ];

    const people = [makePerson('alice', 'Alice'), makePerson('bob', 'Bob')];
    const profiles = buildPersonProfiles([...aliceFaces, ...bobFaces], people);

    const withoutGate = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.4,
      minMargin: 0,
      minMatchRatio: 1,
    });
    assert.ok(withoutGate);

    const withGate = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.4,
      minMargin: 0,
      minMatchRatio: 1,
      requireCohesionGate: true,
    });

    const winnerProfile = profiles.find((p) => p.personId === withoutGate!.personId);
    if (
      winnerProfile?.cohesion !== undefined &&
      withoutGate!.score < winnerProfile.cohesion * COHESION_GATE_FACTOR
    ) {
      assert.equal(withGate, null);
    }
  });

  it('auto-assign ratio rejects ambiguous two-person tie', () => {
    const vecA = l2Normalize([1, 0, 0]);
    const vecB = l2Normalize([0.97, 0.24, 0]);
    const query = l2Normalize([0.98, 0.2, 0]);

    const profiles: PersonProfile[] = [
      {
        personId: 'a',
        personName: 'A',
        embedding: vecA,
        referenceEmbeddings: [vecA],
        cohesion: computePersonCohesion([vecA]),
      },
      {
        personId: 'b',
        personName: 'B',
        embedding: vecB,
        referenceEmbeddings: [vecB],
        cohesion: computePersonCohesion([vecB]),
      },
    ];

    const loose = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.5,
      minMargin: 0,
      minMatchRatio: 1,
    });
    assert.ok(loose);

    const strict = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.5,
      minMargin: 0.01,
      minMatchRatio: MIN_MATCH_RATIO_AUTO_ASSIGN,
    });
    assert.equal(strict, null);
  });

  it('retains representative face in gallery after outlier filtering', () => {
    const good = l2Normalize([1, 0, 0]);
    const outlier = l2Normalize([0, 1, 0]);
    const repId = 'rep-face';
    const faces = [
      makeFace('good-1', good, 'alice'),
      makeFace('good-2', l2Normalize([0.98, 0.02, 0]), 'alice'),
      makeFace(repId, outlier, 'alice'),
    ];
    const people = [makePerson('alice', 'Alice', repId)];

    const profiles = buildPersonProfiles(faces, people);
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0]!.referenceEmbeddings.length, 3);
  });

  it('buildTopMatches returns up to five suggestions with a relaxed score floor', () => {
    const query = l2Normalize([1, 0, 0]);
    const profiles: PersonProfile[] = [
      {
        personId: 'p1',
        personName: 'One',
        embedding: l2Normalize([0.98, 0.02, 0]),
        referenceEmbeddings: [l2Normalize([0.98, 0.02, 0])],
      },
      {
        personId: 'p2',
        personName: 'Two',
        embedding: l2Normalize([0.9, 0.1, 0]),
        referenceEmbeddings: [l2Normalize([0.9, 0.1, 0])],
      },
      {
        personId: 'p3',
        personName: 'Three',
        embedding: l2Normalize([0.82, 0.18, 0]),
        referenceEmbeddings: [l2Normalize([0.82, 0.18, 0])],
      },
      {
        personId: 'p4',
        personName: 'Four',
        embedding: l2Normalize([0.74, 0.26, 0]),
        referenceEmbeddings: [l2Normalize([0.74, 0.26, 0])],
      },
      {
        personId: 'p5',
        personName: 'Five',
        embedding: l2Normalize([0.66, 0.34, 0]),
        referenceEmbeddings: [l2Normalize([0.66, 0.34, 0])],
      },
      {
        personId: 'p6',
        personName: 'Six',
        embedding: l2Normalize([0.58, 0.42, 0]),
        referenceEmbeddings: [l2Normalize([0.58, 0.42, 0])],
      },
    ];

    const relaxed = buildTopMatches(query, profiles, { minScore: 0.55, minMargin: 0.18 });
    assert.equal(relaxed.length, REVIEW_TOP_MATCH_LIMIT);
    assert.equal(relaxed[0]?.personId, 'p1');
    assert.ok((relaxed[0]?.score ?? 0) >= 0.55);
    assert.equal(relaxed[0]?.certain, false);

    const belowConfirmThreshold = buildTopMatches(query, profiles, { minScore: 0.7, minMargin: 0.2 });
    assert.ok(belowConfirmThreshold.length > 0);
    assert.equal(belowConfirmThreshold[0]?.certain, false);
    assert.ok((belowConfirmThreshold[0]?.score ?? 0) < 0.7 || belowConfirmThreshold[0]?.certain === false);
  });

  it('matches using avatar-only person profile', () => {
    const base = l2Normalize([1, 0, 0]);
    const query = l2Normalize([0.98, 0.2, 0]);
    const person = {
      id: 'alice',
      name: 'Alice',
      createdAt: 0,
      avatarEmbedding: base,
      avatarEmbeddingVersion: CURRENT_EMBEDDING_VERSION,
    };

    const profiles = buildPersonProfiles([], [person], CURRENT_EMBEDDING_VERSION);
    assert.equal(profiles.length, 1);
    assert.equal(profiles[0]!.personId, 'alice');

    const match = findBestPersonMatchWithMargin(query, profiles, {
      minScore: 0.5,
      minMargin: 0.05,
      minMatchRatio: 1.05,
    });
    assert.equal(match?.personId, 'alice');
  });

  it('ranks matches for unknown face embedding (getFaceMatchSuggestions contract)', () => {
    const aliceBase = l2Normalize([1, 0, 0]);
    const queryFace = makeFace('unknown', l2Normalize([0.97, 0.03, 0]));
    const aliceFaces = [
      makeFace('a1', aliceBase, 'alice'),
      makeFace('a2', l2Normalize([0.98, 0.02, 0]), 'alice'),
    ];
    const people = [makePerson('alice', 'Alice', 'a1')];
    const profiles = buildPersonProfiles([...aliceFaces, queryFace], people);
    const matches = buildTopMatches(queryFace.embedding, profiles, {
      minScore: 0.55,
      minMargin: 0.18,
    });
    assert.equal(matches[0]?.personId, 'alice');
    assert.ok((matches[0]?.score ?? 0) > 0.9);
  });
});
