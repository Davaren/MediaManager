import { bootMark } from '../../../src/shared/bootLog';
import { waitForAppLoadInteractiveOrTimeout } from './appLoadInteractive';

export interface StartupJob {
  id: string;
  run: () => Promise<void>;
}

let chain: Promise<void> = Promise.resolve();

/** Run startup jobs one at a time so long work yields the main-process event loop between phases. */
export function enqueueStartupJob(id: string, run: () => Promise<void>): void {
  chain = chain.then(async () => {
    bootMark(`${id}:start`);
    try {
      await run();
      bootMark(`${id}:done`);
    } catch (err) {
      bootMark(`${id}:failed`);
      console.warn(`[PhotoManager] Startup job ${id} failed:`, err);
    }
  });
}

/**
 * Low-priority startup work (EXIF backfill, thumb pregen) — waits until the renderer
 * reports core app-load milestones, or a safety timeout in headless / bypassed UI.
 */
export function enqueueDeferredStartupJob(id: string, run: () => Promise<void>): void {
  enqueueStartupJob(id, async () => {
    bootMark(`${id}:waiting-app-load`);
    await waitForAppLoadInteractiveOrTimeout();
    await run();
  });
}

/** @internal test helper — wait until all enqueued startup jobs finish. */
export function flushStartupJobsForTests(): Promise<void> {
  return chain;
}

/** @internal test helper */
export function resetStartupJobQueueForTests(): void {
  chain = Promise.resolve();
}
