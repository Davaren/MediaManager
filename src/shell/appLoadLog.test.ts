import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { bootMark, getBootMarks, resetBootLogForTests } from '../shared/bootLog';
import {
  noteAppLoadBypassed,
  noteAppLoadMilestone,
  noteAppLoadSecondary,
  resetAppLoadLogForTests,
} from './appLoadLog';

vi.mock('../api', () => ({
  api: {
    notifyAppLoadInteractive: vi.fn().mockResolvedValue(undefined),
  },
}));

describe('appLoadLog', () => {
  const logs: string[] = [];

  beforeEach(() => {
    resetBootLogForTests();
    resetAppLoadLogForTests();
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

  it('logs app-load-start on first milestone', () => {
    noteAppLoadMilestone('shell');
    expect(logs.some((l) => l.includes('renderer:app-load-start'))).toBe(true);
    expect(logs.some((l) => l.includes('renderer:app-load:shell'))).toBe(true);
  });

  it('marks bypassed milestones as complete', () => {
    noteAppLoadBypassed('settings');
    expect(getBootMarks().some((m) => m.label === 'renderer:app-load:settings' && m.detail)).toBe(
      true,
    );
  });

  it('emits app-load-complete when all core milestones finish', () => {
    noteAppLoadMilestone('shell');
    noteAppLoadMilestone('settings');
    noteAppLoadMilestone('locationCounts');
    noteAppLoadMilestone('libraryPhotos', { total: 42 });

    expect(logs.some((l) => l.includes('renderer:app-load-complete'))).toBe(true);
    expect(logs.some((l) => l.includes('── app-load summary'))).toBe(true);
  });

  it('does not duplicate milestones', () => {
    noteAppLoadMilestone('shell');
    noteAppLoadMilestone('shell');
    expect(getBootMarks().filter((m) => m.label === 'renderer:app-load:shell')).toHaveLength(1);
  });

  it('logs secondary loads once', () => {
    noteAppLoadSecondary('people', { count: 3 });
    noteAppLoadSecondary('people', { count: 99 });
    expect(getBootMarks().filter((m) => m.label === 'renderer:app-load:people')).toHaveLength(1);
  });

  it('summary includes marks since app-load-start', () => {
    bootMark('before-app-load');
    noteAppLoadMilestone('shell');
    noteAppLoadMilestone('settings');
    noteAppLoadMilestone('locationCounts');
    noteAppLoadMilestone('libraryPhotos');

    const summaryStart = logs.findIndex((l) => l.includes('── app-load summary'));
    expect(summaryStart).toBeGreaterThanOrEqual(0);
    const summaryBlock = logs.slice(summaryStart);
    expect(summaryBlock.some((l) => l.includes('before-app-load'))).toBe(false);
    expect(summaryBlock.some((l) => l.includes('renderer:app-load:shell'))).toBe(true);
  });
});
