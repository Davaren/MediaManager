import sharp from 'sharp';
import * as fs from 'fs';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { WorkerPool } from './workerPool';
import { resolveWorkerPath } from './workerPath';
import type { ThumbWorkerJob } from './thumbWorkerThread';

function resolveThumbWorkerPath(): string | null {
  return resolveWorkerPath(['thumbWorkerThread.js']);
}

let pool: WorkerPool<ThumbWorkerJob, void> | null = null;
let poolSize = -1;

function effectiveThumbWorkers(): number {
  const { workerConcurrency, decodeConcurrency } = getPerformanceLimits();
  if (workerConcurrency > 0) return workerConcurrency;
  // General workers may be disabled on low RAM, but thumbnail encode must stay off the main process.
  return Math.min(2, decodeConcurrency);
}

function getThumbPool(): WorkerPool<ThumbWorkerJob, void> | null {
  const workerPath = resolveThumbWorkerPath();
  if (!workerPath) return null;

  const workers = effectiveThumbWorkers();
  if (workers === 0) {
    pool?.terminate();
    pool = null;
    poolSize = -1;
    return null;
  }

  if (pool && poolSize === workers) return pool;

  pool?.terminate();
  pool = new WorkerPool<ThumbWorkerJob, void>(
    workerPath,
    workers,
    () => undefined,
    (message) => {
      const payload = message as { error?: string };
      return payload.error ?? null;
    },
  );
  poolSize = workers;
  return pool;
}

/** Resets the thumbnail worker pool so the next call picks up fresh resource limits. */
export function resetThumbWorkerPool(): void {
  pool?.terminate();
  pool = null;
  poolSize = -1;
}

/** Resize a decoded image file to WebP on a worker thread when available. */
export async function resizeThumbInWorker(job: ThumbWorkerJob): Promise<void> {
  const activePool = getThumbPool();
  if (!activePool) {
    const tmp = `${job.outPath}.tmp-${process.pid}`;
    await sharp(job.inputPath, { failOn: 'truncated', sequentialRead: true })
      .rotate()
      .resize(job.thumbSize, job.thumbSize, { fit: 'cover', position: 'attention' })
      .webp({ quality: 78 })
      .toFile(tmp);
    fs.renameSync(tmp, job.outPath);
    return;
  }
  await activePool.run(job);
}
