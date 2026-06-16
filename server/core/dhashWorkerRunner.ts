import fs from 'fs';
import path from 'path';
import sharp from 'sharp';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { WorkerPool } from './workerPool';

function resolveWorkerPath(): string | null {
  const candidates = [
    path.join(__dirname, 'dhashWorkerThread.js'),
    path.join(__dirname, '..', 'server', 'core', 'dhashWorkerThread.js'),
    path.join(__dirname, 'server', 'core', 'dhashWorkerThread.js'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) return candidate;
  }
  return null;
}

async function computeDhashInline(inputPath: string): Promise<string> {
  const buf = await sharp(inputPath, { sequentialRead: true })
    .grayscale()
    .resize(9, 8, { fit: 'fill' })
    .raw()
    .toBuffer();

  let bits = 0n;
  for (let row = 0; row < 8; row++) {
    for (let col = 0; col < 8; col++) {
      const left = buf[row * 9 + col];
      const right = buf[row * 9 + col + 1];
      bits = (bits << 1n) | (left > right ? 1n : 0n);
    }
  }
  return bits.toString(16).padStart(16, '0');
}

let pool: WorkerPool<string, string> | null = null;
let poolSize = -1;

function getDhashPool(): WorkerPool<string, string> | null {
  const workerPath = resolveWorkerPath();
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
    return computeDhashInline(inputPath);
  }
  return activePool.run(inputPath);
}
