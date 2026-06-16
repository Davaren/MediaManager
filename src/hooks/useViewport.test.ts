import { describe, expect, it } from 'vitest';
import {
  BREAKPOINT_COMPACT,
  BREAKPOINT_NARROW,
  isCompactLayout,
  isGridCompactWidth,
  resolveViewportLayout,
} from '../platform/breakpoints';

describe('resolveViewportLayout', () => {
  it('returns narrow at or below narrow breakpoint', () => {
    expect(resolveViewportLayout(BREAKPOINT_NARROW)).toBe('narrow');
    expect(resolveViewportLayout(375)).toBe('narrow');
  });

  it('returns compact between narrow and compact breakpoints', () => {
    expect(resolveViewportLayout(BREAKPOINT_NARROW + 1)).toBe('compact');
    expect(resolveViewportLayout(BREAKPOINT_COMPACT)).toBe('compact');
    expect(resolveViewportLayout(768)).toBe('compact');
  });

  it('returns desktop above compact breakpoint', () => {
    expect(resolveViewportLayout(BREAKPOINT_COMPACT + 1)).toBe('desktop');
    expect(resolveViewportLayout(1280)).toBe('desktop');
  });
});

describe('layout helpers', () => {
  it('isCompactLayout excludes desktop', () => {
    expect(isCompactLayout('desktop')).toBe(false);
    expect(isCompactLayout('compact')).toBe(true);
    expect(isCompactLayout('narrow')).toBe(true);
  });

  it('isGridCompactWidth aligns with compact breakpoint', () => {
    expect(isGridCompactWidth(BREAKPOINT_COMPACT)).toBe(true);
    expect(isGridCompactWidth(BREAKPOINT_COMPACT + 1)).toBe(false);
  });
});
