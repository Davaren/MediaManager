import { describe, expect, it } from 'vitest';
import { shouldReloadFaceOverlay } from './viewerOrchestrationRefs';

describe('shouldReloadFaceOverlay', () => {
  it('allows reload when open photo matches target', () => {
    expect(shouldReloadFaceOverlay('p1', 'p1')).toBe(true);
  });

  it('blocks reload when target photo differs from open photo', () => {
    expect(shouldReloadFaceOverlay('p1', 'p2')).toBe(false);
  });

  it('allows unscoped reload when no open photo id is set', () => {
    expect(shouldReloadFaceOverlay(null, 'p2')).toBe(true);
  });

  it('allows reload when target photo id is omitted', () => {
    expect(shouldReloadFaceOverlay('p1')).toBe(true);
  });
});
