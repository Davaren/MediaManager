import { bootMark, bootAdvanceSummaryCursor, bootMarkOnce, bootSummarySince, type BootMarkDetail } from '../shared/bootLog';
import { enabledDataLoads, startupBypassSnapshot } from '../shared/startupBypass';
import { api } from '../api';

/** Core milestones for first interactive library shell (maps to startup bypass keys). */
export type AppLoadMilestone = 'shell' | 'settings' | 'locationCounts' | 'libraryPhotos';

const CORE_MILESTONES: AppLoadMilestone[] = [
  'shell',
  'settings',
  'locationCounts',
  'libraryPhotos',
];

const completed = new Set<AppLoadMilestone>();
let appLoadStarted = false;
let appLoadCompleteLogged = false;

function ensureAppLoadStarted(): void {
  if (appLoadStarted) return;
  appLoadStarted = true;
  bootMark('renderer:app-load-start', {
    enabled: enabledDataLoads(),
    bypass: startupBypassSnapshot(),
  });
  bootAdvanceSummaryCursor();
}

export function noteAppLoadMilestone(milestone: AppLoadMilestone, detail?: BootMarkDetail): void {
  if (completed.has(milestone)) return;
  ensureAppLoadStarted();
  completed.add(milestone);
  bootMark(`renderer:app-load:${milestone}`, detail);
  maybeMarkAppLoadComplete();
}

export function noteAppLoadBypassed(milestone: AppLoadMilestone): void {
  noteAppLoadMilestone(milestone, { bypassed: true });
}

/** Secondary startup loads (people, geo, AI status, etc.) — logged once, not part of core gate. */
export function noteAppLoadSecondary(label: string, detail?: BootMarkDetail): void {
  bootMarkOnce(`renderer:app-load:${label}`, detail);
}

function maybeMarkAppLoadComplete(): void {
  if (appLoadCompleteLogged) return;
  if (!CORE_MILESTONES.every((m) => completed.has(m))) return;
  appLoadCompleteLogged = true;
  bootMark('renderer:app-load-complete', {
    milestones: CORE_MILESTONES,
    enabled: enabledDataLoads(),
    bypass: startupBypassSnapshot(),
  });
  bootSummarySince('app-load');
  void Promise.resolve(api.notifyAppLoadInteractive?.()).catch(() => {
    /* optional on platforms without backend hook */
  });
}

/** @internal test helper */
export function resetAppLoadLogForTests(): void {
  completed.clear();
  appLoadStarted = false;
  appLoadCompleteLogged = false;
}
