import { describe, expect, it } from 'vitest';
import {
  applyReviewSyncDelta,
  createReviewSyncTombstones,
  mapTagReviewChange,
  mergeReviewDeltaIntoQueue,
  shouldIgnoreReviewSyncDelta,
} from './reviewQueueSync';
import type { UnifiedReviewQueue } from '../shared/types';

const baseQueue: UnifiedReviewQueue = {
  faces: [
    { id: 'a', kind: 'unassigned', faceIds: ['f1'], photoIds: ['p1'], representativeFaceId: 'f1', sampleFaceIds: ['f1'], topMatches: [] },
    { id: 'b', kind: 'unassigned', faceIds: ['f2'], photoIds: ['p2'], representativeFaceId: 'f2', sampleFaceIds: ['f2'], topMatches: [] },
    { id: 'c', kind: 'unassigned', faceIds: ['f3'], photoIds: ['p3'], representativeFaceId: 'f3', sampleFaceIds: ['f3'], topMatches: [] },
  ],
  tags: [
    { tag: 'beach', photoIds: ['p1', 'p2', 'p3'], photoCount: 3 },
    { tag: 'sunset', photoIds: ['p4'], photoCount: 1 },
  ],
  stats: {
    unassignedFaces: 3,
    suggestedMatches: 0,
    pendingTags: 4,
    placeholderCount: 0,
  },
  partial: false,
};

describe('applyReviewSyncDelta', () => {
  it('removes face clusters in place without reordering the rest', () => {
    const tombstones = createReviewSyncTombstones();
    const next = applyReviewSyncDelta(
      baseQueue,
      { faceRemovals: ['b'] },
      tombstones,
    );
    expect(next?.faces.map((item) => item.id)).toEqual(['a', 'c']);
  });

  it('patches a shrunk cluster while preserving order', () => {
    const tombstones = createReviewSyncTombstones();
    const shrunk = {
      ...baseQueue.faces[0],
      faceIds: ['f1', 'f4'],
      photoIds: ['p1', 'p4'],
    };
    const next = applyReviewSyncDelta(
      baseQueue,
      { facePatches: [shrunk] },
      tombstones,
    );
    expect(next?.faces[0].faceIds).toEqual(['f1', 'f4']);
    expect(next?.faces.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });

  it('removes a tag group entirely', () => {
    const tombstones = createReviewSyncTombstones();
    const next = applyReviewSyncDelta(
      baseQueue,
      { tagRemovals: ['beach'], stats: { ...baseQueue.stats, pendingTags: 1 } },
      tombstones,
    );
    expect(next?.tags.map((g) => g.tag)).toEqual(['sunset']);
  });

  it('patches a tag group on partial accept', () => {
    const tombstones = createReviewSyncTombstones();
    const mapped = mapTagReviewChange('beach', ['p1'], baseQueue);
    const next = applyReviewSyncDelta(baseQueue, mapped!, tombstones);
    expect(next?.tags.find((g) => g.tag === 'beach')?.photoIds).toEqual(['p2', 'p3']);
    expect(next?.tags.map((g) => g.tag)).toEqual(['beach', 'sunset']);
  });
});

describe('shouldIgnoreReviewSyncDelta', () => {
  it('ignores duplicate assign deltas when removals are already tombstoned', () => {
    const tombstones = createReviewSyncTombstones();
    tombstones.faceClusterIds.add('b');
    expect(
      shouldIgnoreReviewSyncDelta(
        {
          faceRemovals: ['b'],
          facePatches: [{ ...baseQueue.faces[0] }],
        },
        tombstones,
      ),
    ).toBe(true);
  });

  it('still applies deltas with new cluster inserts', () => {
    const tombstones = createReviewSyncTombstones();
    tombstones.faceClusterIds.add('b');
    expect(
      shouldIgnoreReviewSyncDelta(
        {
          faceRemovals: ['b'],
          faceInserts: [{ ...baseQueue.faces[2] }],
        },
        tombstones,
      ),
    ).toBe(false);
  });
});

describe('mergeReviewDeltaIntoQueue', () => {
  it('removes assigned clusters in place without reordering the rest', () => {
    const next = mergeReviewDeltaIntoQueue(baseQueue, {
      faces: [],
      removedIds: ['b'],
      stats: { ...baseQueue.stats, unassignedFaces: 2 },
      badgeCount: 2,
      faceReviewCount: 2,
      tagReviewCount: 2,
    });
    expect(next.faces.map((item) => item.id)).toEqual(['a', 'c']);
    expect(next.partial).toBe(false);
  });
});
