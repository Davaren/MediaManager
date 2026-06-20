import { describe, expect, it } from 'vitest';
import { isImmediateTaskPatch } from './coalesceProgress';

describe('isImmediateTaskPatch', () => {
  it('defers progress-only patches', () => {
    expect(isImmediateTaskPatch({ progress: { done: 1, total: 10 } })).toBe(false);
  });

  it('flushes immediately for lifecycle changes', () => {
    expect(isImmediateTaskPatch({ status: 'completed' })).toBe(true);
    expect(isImmediateTaskPatch({ error: 'failed' })).toBe(true);
    expect(isImmediateTaskPatch({ dismissed: true })).toBe(true);
  });
});
