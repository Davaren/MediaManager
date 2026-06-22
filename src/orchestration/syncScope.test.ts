import { describe, expect, it } from 'vitest';
import { resolveSyncScope, syncScopeAllows } from './syncScope';

describe('syncScope', () => {
  it('defaults missing scope to full', () => {
    expect(resolveSyncScope({})).toBe('full');
    expect(resolveSyncScope({ reason: 'test' })).toBe('full');
  });

  it('full scope allows all subscriber gates', () => {
    expect(syncScopeAllows('full', 'people')).toBe(true);
    expect(syncScopeAllows('full', ['metadata', 'review'])).toBe(true);
  });

  it('narrow scopes only allow matching gates', () => {
    expect(syncScopeAllows('people', 'people')).toBe(true);
    expect(syncScopeAllows('people', 'review')).toBe(false);
    expect(syncScopeAllows('metadata', ['full', 'metadata'])).toBe(true);
    expect(syncScopeAllows('review', 'people')).toBe(false);
  });
});
