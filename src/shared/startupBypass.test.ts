import { describe, expect, it, beforeEach } from 'vitest';
import {
  enableNextDataLoad,
  setAllStartupBypass,
  setStartupBypass,
  startupBypassSnapshot,
  STARTUP_DATA_LOAD_ORDER,
} from './startupBypass';

describe('enableNextDataLoad', () => {
  beforeEach(() => {
    setAllStartupBypass(true);
  });

  it('enables loads in STARTUP_DATA_LOAD_ORDER', () => {
    expect(enableNextDataLoad()).toBe('settings');
    expect(startupBypassSnapshot().settings).toBe(false);

    expect(enableNextDataLoad()).toBe('locationCounts');
    expect(startupBypassSnapshot().locationCounts).toBe(false);
  });

  it('returns null when every load is already enabled', () => {
    for (const key of STARTUP_DATA_LOAD_ORDER) {
      setStartupBypass(key, false);
    }
    expect(enableNextDataLoad()).toBeNull();
  });
});
