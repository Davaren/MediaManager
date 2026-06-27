import { describe, expect, it } from 'vitest';
import { deferSettingsRefetchOnLeaf } from './deferSettingsRefetch';

describe('deferSettingsRefetchOnLeaf', () => {
  it('defers on settings sections', () => {
    expect(deferSettingsRefetchOnLeaf('settings:general')).toBe(true);
    expect(deferSettingsRefetchOnLeaf('settings:ai')).toBe(true);
  });

  it('does not defer on other routes', () => {
    expect(deferSettingsRefetchOnLeaf('all')).toBe(false);
    expect(deferSettingsRefetchOnLeaf('people')).toBe(false);
    expect(deferSettingsRefetchOnLeaf(null)).toBe(false);
    expect(deferSettingsRefetchOnLeaf(undefined)).toBe(false);
  });
});
