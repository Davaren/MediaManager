import { describe, expect, it } from 'vitest';
import {
  formatTaskProgressLabel,
  hasProgressCounts,
  progressPercent,
  resolveProgressCounts,
} from './progressLabel';

describe('resolveProgressCounts', () => {
  it('prefers done/total when total is set', () => {
    expect(resolveProgressCounts({ done: 3, total: 10, workDone: 1, workTotal: 5 })).toEqual({
      done: 3,
      total: 10,
    });
  });

  it('falls back to workDone/workTotal when total is zero', () => {
    expect(resolveProgressCounts({ done: 0, total: 0, workDone: 2, workTotal: 8 })).toEqual({
      done: 2,
      total: 8,
    });
  });
});

describe('formatTaskProgressLabel', () => {
  it('shows n / count when totals are known, even at zero', () => {
    expect(formatTaskProgressLabel({ done: 0, total: 120, label: 'Comparing photos' })).toBe(
      '0 / 120',
    );
  });

  it('shows n / count for in-progress work', () => {
    expect(formatTaskProgressLabel({ done: 45, total: 200, label: 'Hashing photos' })).toBe(
      '45 / 200',
    );
  });

  it('uses label when no counts are available', () => {
    expect(formatTaskProgressLabel({ done: 0, total: 0, label: 'Starting scan' })).toBe(
      'Starting scan',
    );
  });

  it('uses fallback when nothing is known', () => {
    expect(formatTaskProgressLabel(null, 'Working…')).toBe('Working…');
  });
});

describe('hasProgressCounts', () => {
  it('is true when a countable total exists', () => {
    expect(hasProgressCounts({ done: 0, total: 10 })).toBe(true);
  });

  it('is false when totals are unknown', () => {
    expect(hasProgressCounts({ done: 0, total: 0, label: 'Starting' })).toBe(false);
  });
});

describe('progressPercent', () => {
  it('returns zero for counted work at the start', () => {
    expect(progressPercent({ done: 0, total: 50 })).toBe(0);
  });

  it('returns rounded percentage when counts exist', () => {
    expect(progressPercent({ done: 1, total: 3 })).toBe(33);
  });
});
