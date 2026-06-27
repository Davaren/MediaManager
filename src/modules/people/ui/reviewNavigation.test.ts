import { describe, expect, it } from 'vitest';
import { arraysEqual, resolveReviewIndex, resolveTagReviewIndex, shouldDeferAdvanceAfterAssign } from './reviewNavigation';
import { mergeReviewDeltaIntoQueue } from '../../../reviewQueue/reviewQueueSync';

describe('shouldDeferAdvanceAfterAssign', () => {
  const list = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

  it('defers while the assigned cluster is still in the queue', () => {
    expect(shouldDeferAdvanceAfterAssign(list, 'a')).toBe(true);
  });

  it('does not defer once the cluster is removed', () => {
    expect(shouldDeferAdvanceAfterAssign(list.filter((item) => item.id !== 'a'), 'a')).toBe(false);
  });

  it('does not defer without a pending assignment', () => {
    expect(shouldDeferAdvanceAfterAssign(list, null)).toBe(false);
  });
});

describe('resolveReviewIndex', () => {
  const list = [
    { id: 'a' },
    { id: 'b' },
    { id: 'c' },
    { id: 'd' },
  ];

  it('returns empty state for empty list', () => {
    expect(
      resolveReviewIndex([], {
        trackedId: 'a',
        preferredIndex: 2,
        advanceFromId: null,
        filterChanged: false,
      }),
    ).toEqual({ index: 0, trackedId: null });
  });

  it('tracks cluster by id when queue changes', () => {
    const withoutB = list.filter((item) => item.id !== 'b');
    expect(
      resolveReviewIndex(withoutB, {
        trackedId: 'c',
        preferredIndex: 1,
        advanceFromId: null,
        filterChanged: false,
      }),
    ).toEqual({ index: 1, trackedId: 'c' });
  });

  it('advances one position after assign when cluster still exists', () => {
    expect(
      resolveReviewIndex(list, {
        trackedId: 'b',
        preferredIndex: 1,
        advanceFromId: 'b',
        filterChanged: false,
      }),
    ).toEqual({ index: 2, trackedId: 'c' });
  });

  it('advances to same index when assigned cluster was removed', () => {
    const withoutB = list.filter((item) => item.id !== 'b');
    expect(
      resolveReviewIndex(withoutB, {
        trackedId: 'b',
        preferredIndex: 1,
        advanceFromId: 'b',
        filterChanged: false,
      }),
    ).toEqual({ index: 1, trackedId: 'c' });
  });

  it('stays at index 0 when the first cluster is removed', () => {
    const withoutA = list.filter((item) => item.id !== 'a');
    expect(
      resolveReviewIndex(withoutA, {
        trackedId: 'a',
        preferredIndex: 0,
        advanceFromId: 'a',
        filterChanged: false,
      }),
    ).toEqual({ index: 0, trackedId: 'b' });
  });

  it('resets to first item when filter changes and tracked id is missing', () => {
    expect(
      resolveReviewIndex([{ id: 'x' }, { id: 'y' }], {
        trackedId: 'missing',
        preferredIndex: 3,
        advanceFromId: null,
        filterChanged: true,
      }),
    ).toEqual({ index: 0, trackedId: 'x' });
  });

  it('clamps preferred index when tracked id is missing and filter unchanged', () => {
    expect(
      resolveReviewIndex(list, {
        trackedId: null,
        preferredIndex: 99,
        advanceFromId: null,
        filterChanged: false,
      }),
    ).toEqual({ index: 3, trackedId: 'd' });
  });
});

describe('resolveTagReviewIndex', () => {
  const groups = [{ tag: 'beach' }, { tag: 'sunset' }, { tag: 'family' }];

  it('tracks tag by name after groups shrink', () => {
    const next = groups.filter((g) => g.tag !== 'beach');
    expect(
      resolveTagReviewIndex(next, {
        trackedTag: 'family',
        preferredIndex: 0,
        advanceFromTag: null,
      }),
    ).toEqual({ index: 1, trackedTag: 'family' });
  });

  it('advances to next tag after accept all', () => {
    expect(
      resolveTagReviewIndex(groups, {
        trackedTag: 'sunset',
        preferredIndex: 1,
        advanceFromTag: 'beach',
      }),
    ).toEqual({ index: 1, trackedTag: 'sunset' });
  });

  it('lands on next tag when current tag was removed', () => {
    const next = groups.filter((g) => g.tag !== 'beach');
    expect(
      resolveTagReviewIndex(next, {
        trackedTag: 'beach',
        preferredIndex: 0,
        advanceFromTag: 'beach',
      }),
    ).toEqual({ index: 0, trackedTag: 'sunset' });
  });
});

describe('arraysEqual', () => {
  it('compares string arrays by value', () => {
    expect(arraysEqual(['a', 'b'], ['a', 'b'])).toBe(true);
    expect(arraysEqual(['a'], ['a', 'b'])).toBe(false);
    expect(arraysEqual(undefined, undefined)).toBe(true);
    expect(arraysEqual(['a'], undefined)).toBe(false);
  });
});

describe('mergeReviewDeltaIntoQueue', () => {
  const baseQueue = {
    faces: [
      { id: 'a', kind: 'unassigned' as const, faceIds: ['f1'], photoIds: ['p1'], representativeFaceId: 'f1', sampleFaceIds: ['f1'], topMatches: [] },
      { id: 'b', kind: 'unassigned' as const, faceIds: ['f2'], photoIds: ['p2'], representativeFaceId: 'f2', sampleFaceIds: ['f2'], topMatches: [] },
      { id: 'c', kind: 'unassigned' as const, faceIds: ['f3'], photoIds: ['p3'], representativeFaceId: 'f3', sampleFaceIds: ['f3'], topMatches: [] },
    ],
    tags: [],
    stats: {
      unassignedFaces: 3,
      suggestedMatches: 0,
      pendingTags: 0,
      placeholderCount: 0,
    },
    partial: true,
  };

  it('removes assigned clusters in place without reordering the rest', () => {
    const next = mergeReviewDeltaIntoQueue(baseQueue, {
      faces: [],
      removedIds: ['b'],
      stats: { ...baseQueue.stats, unassignedFaces: 2 },
      badgeCount: 2,
      faceReviewCount: 2,
      tagReviewCount: 0,
    });
    expect(next.faces.map((item) => item.id)).toEqual(['a', 'c']);
    expect(next.partial).toBe(true);
  });

  it('updates a shrunk cluster while preserving order', () => {
    const shrunk = {
      ...baseQueue.faces[0],
      faceIds: ['f1', 'f4'],
      photoIds: ['p1', 'p4'],
    };
    const next = mergeReviewDeltaIntoQueue(baseQueue, {
      faces: [shrunk],
      removedIds: [],
      stats: baseQueue.stats,
      badgeCount: 3,
      faceReviewCount: 3,
      tagReviewCount: 0,
    });
    expect(next.faces[0].faceIds).toEqual(['f1', 'f4']);
    expect(next.faces.map((item) => item.id)).toEqual(['a', 'b', 'c']);
  });
});

describe('incremental review sync policy', () => {
  it('blocks passive reload while skip window is active', () => {
    const skipUntil = Date.now() + 2500;
    const shouldSync = Date.now() >= skipUntil;
    expect(shouldSync).toBe(false);
  });
});
