export function yieldEventLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

/** Yield when at least `intervalMs` have elapsed since `lastYieldMs`; returns updated timestamp. */
export async function yieldIfBusy(lastYieldMs: number, intervalMs: number): Promise<number> {
  if (Date.now() - lastYieldMs >= intervalMs) {
    await yieldEventLoop();
    return Date.now();
  }
  return lastYieldMs;
}
