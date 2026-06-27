import { bootMark } from '../../../src/shared/bootLog';

const APP_LOAD_INTERACTIVE_TIMEOUT_MS = 120_000;

let interactive = false;
let headlessMode = false;
const waiters: Array<() => void> = [];

/** Headless server has no renderer milestones — deferred jobs run immediately. */
export function setStartupJobsHeadlessMode(enabled = true): void {
  headlessMode = enabled;
  if (enabled) {
    signalAppLoadInteractive('headless');
  }
}

/** Renderer reported core app-load milestones (shell, settings, counts, library grid). */
export function signalAppLoadInteractive(source: 'renderer' | 'headless' | 'timeout' = 'renderer'): void {
  if (interactive) return;
  interactive = true;
  bootMark('startup:app-load-interactive', { source });
  for (const resolve of waiters) resolve();
  waiters.length = 0;
}

export function isAppLoadInteractive(): boolean {
  return interactive;
}

export function waitForAppLoadInteractive(): Promise<void> {
  if (interactive || headlessMode) return Promise.resolve();
  return new Promise<void>((resolve) => {
    waiters.push(resolve);
  });
}

/** Wait for renderer interactive signal, with a safety timeout for bypassed/missing UI. */
export async function waitForAppLoadInteractiveOrTimeout(): Promise<void> {
  if (interactive || headlessMode) return;
  bootMark('startup:app-load-wait');
  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = (): void => {
      if (settled) return;
      settled = true;
      resolve();
    };
    const timeout = setTimeout(() => {
      signalAppLoadInteractive('timeout');
      finish();
    }, APP_LOAD_INTERACTIVE_TIMEOUT_MS);
    void waitForAppLoadInteractive().then(() => {
      clearTimeout(timeout);
      finish();
    });
  });
  bootMark('startup:app-load-wait-done');
}

/** @internal test helper */
export function resetAppLoadInteractiveForTests(): void {
  interactive = false;
  headlessMode = false;
  waiters.length = 0;
}
