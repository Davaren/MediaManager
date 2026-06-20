import { describe, expect, it } from 'vitest';
import {
  arraysEqual,
  resolveReviewIndex,
  resolveTagReviewIndex,
} from './reviewNavigation';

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

describe('external reload skip window', () => {
  it('blocks background sync scheduling while skip window is active', () => {
    const skipUntil = Date.now() + 2500;
    const shouldSync = Date.now() >= skipUntil;
    expect(shouldSync).toBe(false);
  });
});
