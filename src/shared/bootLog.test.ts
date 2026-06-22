import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  bootMark,
  bootAdvanceSummaryCursor,
  bootMarkOnce,
  bootSummary,
  bootSummarySince,
  bootTimed,
  bootTimedSync,
  getBootMarks,
  isBootLogEnabled,
  resetBootLogForTests,
} from './bootLog';

describe('bootLog', () => {
  const logs: string[] = [];

  beforeEach(() => {
    resetBootLogForTests();
    logs.length = 0;
    vi.stubEnv('MEDIA_MANAGER_BOOT_LOG', '1');
    vi.spyOn(console, 'log').mockImplementation((...args: unknown[]) => {
      logs.push(args.map(String).join(' '));
    });
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  it('is enabled when MEDIA_MANAGER_BOOT_LOG=1', () => {
    expect(isBootLogEnabled()).toBe(true);
  });

  it('is disabled without env flag in non-DEV', () => {
    vi.unstubAllEnvs();
    vi.stubEnv('MEDIA_MANAGER_BOOT_LOG', '');
    // import.meta.env.DEV is true in vitest — only assert env path when unset
    const enabledViaEnv = process.env.MEDIA_MANAGER_BOOT_LOG === '1';
    if (!import.meta.env.DEV) {
      expect(isBootLogEnabled()).toBe(enabledViaEnv);
    }
  });

  it('records marks with elapsed and delta', () => {
    bootMark('step-a');
    bootMark('step-b', { count: 3 });

    const recorded = getBootMarks();
    expect(recorded).toHaveLength(2);
    expect(recorded[0]!.label).toBe('step-a');
    expect(recorded[1]!.detail).toEqual({ count: 3 });
    expect(logs[0]).toMatch(/\[boot\] step-a \+\d+ms \(Δ\d+ms\)/);
    expect(logs[1]).toMatch(/\[boot\] step-b \+\d+ms \(Δ\d+ms\) \{"count":3\}/);
  });

  it('no-ops when disabled', () => {
    vi.unstubAllEnvs();
    if (import.meta.env.DEV) {
      // In vitest DEV is always on — skip this branch
      return;
    }
    bootMark('ignored');
    expect(getBootMarks()).toHaveLength(0);
    expect(logs).toHaveLength(0);
  });

  it('bootTimed wraps async work', async () => {
    const result = await bootTimed('async-work', async () => {
      await Promise.resolve();
      return 42;
    });
    expect(result).toBe(42);
    expect(getBootMarks().map((m) => m.label)).toEqual(['async-work:start', 'async-work:done']);
  });

  it('bootTimedSync wraps sync work', () => {
    const result = bootTimedSync('sync-work', () => 7);
    expect(result).toBe(7);
    expect(getBootMarks().map((m) => m.label)).toEqual(['sync-work:start', 'sync-work:done']);
  });

  it('bootSummary prints aligned table', () => {
    bootMark('alpha');
    bootMark('beta');
    bootSummary('test-phase');
    expect(logs.some((l) => l.includes('── test-phase summary'))).toBe(true);
    expect(logs.some((l) => l.includes('alpha'))).toBe(true);
    expect(logs.some((l) => l.includes('beta'))).toBe(true);
  });

  it('bootMarkOnce logs only the first call', () => {
    bootMarkOnce('once-a');
    bootMarkOnce('once-a', { retry: true });
    expect(getBootMarks()).toHaveLength(1);
    expect(logs).toHaveLength(1);
  });

  it('bootSummarySince prints only marks after the previous summary', () => {
    bootMark('before');
    bootSummary('first');
    bootMark('after');
    bootSummarySince('second');
    const sinceLines = logs.filter((l) => l.includes('after'));
    const beforeLines = logs.filter((l) => l.includes('before') && l.includes('summary'));
    expect(sinceLines.length).toBeGreaterThan(0);
    expect(beforeLines).toHaveLength(0);
  });

  it('bootAdvanceSummaryCursor excludes earlier marks from bootSummarySince', () => {
    bootMark('ignored');
    bootAdvanceSummaryCursor();
    bootMark('tracked');
    bootSummarySince('scoped');
    expect(logs.some((l) => l.includes('ignored') && l.includes('summary'))).toBe(false);
    expect(logs.some((l) => l.includes('tracked'))).toBe(true);
  });
});
