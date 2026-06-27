import { bootMark, bootMarkOnce, bootSummary } from '../shared/bootLog';
import { noteAppLoadMilestone } from './appLoadLog';

let librarySummaryLogged = false;

/** Dev-only boot performance marks for shell vs data readiness. */
export function markShellPaint(): void {
  bootMark('renderer:shell-paint');
  noteAppLoadMilestone('shell');
  if (!import.meta.env.DEV) return;
  try {
    performance.mark('shell-paint');
  } catch {
    // Ignore when Performance API unavailable.
  }
}

export function markLibraryDataReady(detail?: { total?: number }): void {
  bootMarkOnce('renderer:library-grid-ready', detail);
  if (!import.meta.env.DEV) return;
  try {
    performance.mark('library-data-ready');
    const measure = performance.measure('boot-to-library-data', 'shell-paint', 'library-data-ready');
    if (measure?.duration != null) {
      bootMarkOnce('renderer:boot-to-library-data', { ms: Math.round(measure.duration) });
      console.log(`[boot] renderer:boot-to-library-data=${Math.round(measure.duration)}ms`);
    }
  } catch {
    // Ignore when marks missing or API unavailable.
  }
  if (!librarySummaryLogged) {
    librarySummaryLogged = true;
    bootSummary('renderer-to-library');
  }
}

/** @internal test helper */
export function resetBootMetricsForTests(): void {
  librarySummaryLogged = false;
}
