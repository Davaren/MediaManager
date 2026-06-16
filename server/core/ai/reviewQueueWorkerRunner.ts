import { Worker } from 'worker_threads';
import type { ClusterProgress, FaceReviewItem } from '../../../src/shared/types';
import { resolveWorkerPath } from '../workerPath';
import {
  buildReviewQueueFacesAsync,
  type ReviewQueueFacesBuildInput,
  type ReviewQueueBatchCallback,
  type ReviewQueueWorkerMessage,
} from './reviewQueueBuild';

function resolveReviewQueueWorkerPath(): string | null {
  return resolveWorkerPath(['ai', 'reviewQueueWorkerThread.js']);
}

export function runReviewQueueFacesBuild(
  input: ReviewQueueFacesBuildInput,
  onBatch?: ReviewQueueBatchCallback,
): Promise<FaceReviewItem[]> {
  const workerPath = resolveReviewQueueWorkerPath();
  if (!workerPath) {
    return buildReviewQueueFacesAsync(input, onBatch);
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    const worker = new Worker(workerPath, { workerData: input });
    worker.on('message', (message: ReviewQueueWorkerMessage) => {
      if (message.type === 'batch') {
        if (onBatch) {
          void Promise.resolve(onBatch(message.items, message.progress)).catch((err) => {
            if (!settled) {
              settled = true;
              reject(err);
            }
          });
        }
        return;
      }
      if (message.type === 'done' && !settled) {
        settled = true;
        resolve(message.items);
      }
    });
    worker.once('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
    worker.once('exit', (code) => {
      if (!settled && code !== 0) {
        settled = true;
        reject(new Error(`Review queue worker exited with code ${code}`));
      }
    });
  });
}

export type { ClusterProgress };
