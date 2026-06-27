import { describe, expect, it } from 'vitest';
import { pickGridSpacing, snapDocCoord } from './viewOverlay';

describe('viewOverlay', () => {
  it('pickGridSpacing scales with zoom', () => {
    expect(pickGridSpacing(0.1, 20)).toBeGreaterThanOrEqual(20);
    expect(pickGridSpacing(2, 20)).toBe(20);
  });

  it('snapDocCoord rounds to grid when enabled', () => {
    expect(snapDocCoord(23, 20, true)).toBe(20);
    expect(snapDocCoord(23, 20, false)).toBe(23);
  });
});
