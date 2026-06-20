export { shouldReportItemProgress } from '../../src/shared/progressReporting';

/** Throttle high-frequency byte/chunk download callbacks (~4–10 Hz). */
export function createThrottledProgressCallback(
  onProgress: (done: number, total: number) => void,
  minIntervalMs = 100,
): (done: number, total: number) => void {
  let lastEmitMs = 0;
  let lastDone = 0;
  let lastTotal = 0;

  return (done: number, total: number) => {
    lastDone = done;
    lastTotal = total;
    const now = Date.now();
    const isTerminal = total > 0 && done >= total;
    if (isTerminal || now - lastEmitMs >= minIntervalMs || lastEmitMs === 0) {
      lastEmitMs = now;
      onProgress(done, total);
    }
  };
}

export function flushThrottledProgress(
  throttled: (done: number, total: number) => void,
  done: number,
  total: number,
): void {
  throttled(done, total);
}

export function createThrottledDownloadProgress(
  onProgress: (label: string, done: number, total: number) => void,
  minIntervalMs = 100,
): (label: string, done: number, total: number) => void {
  let lastLabel = '';
  const throttled = createThrottledProgressCallback((done, total) => {
    onProgress(lastLabel, done, total);
  }, minIntervalMs);
  return (label, done, total) => {
    lastLabel = label;
    throttled(done, total);
  };
}
