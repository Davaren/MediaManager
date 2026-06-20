import sharp from 'sharp';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { WorkerPool } from './workerPool';
import { resolveWorkerPath } from './workerPath';
import { computeDhashFromPath } from './photoDhashSharp';

function resolveDhashWorkerPath(): string | null {
  return resolveWorkerPath(['dhashWorkerThread.js']);
}

let pool: WorkerPool<string, string> | null = null;
let poolSize = -1;

function getDhashPool(): WorkerPool<string, string> | null {
  const workerPath = resolveDhashWorkerPath();
  if (!workerPath) return null;

  const { workerConcurrency } = getPerformanceLimits();
  if (workerConcurrency === 0) {
    pool?.terminate();
    pool = null;
    poolSize = -1;
    return null;
  }

  if (pool && poolSize === workerConcurrency) return pool;

  pool?.terminate();
  pool = new WorkerPool<string, string>(
    workerPath,
    workerConcurrency,
    (message) => {
      const payload = message as { dhash?: string };
      return payload.dhash ?? '';
    },
    (message) => {
      const payload = message as { error?: string };
      return payload.error ?? null;
    },
  );
  poolSize = workerConcurrency;
  return pool;
}

/** Resets the dhash worker pool so the next call picks up fresh resource limits. */
export function resetDhashWorkerPool(): void {
  pool?.terminate();
  pool = null;
  poolSize = -1;
}

export function computeDhashInWorker(inputPath: string): Promise<string> {
  const activePool = getDhashPool();
  if (!activePool) {
    return computeDhashFromPath(inputPath);
  }
  return activePool.run(inputPath);
}
