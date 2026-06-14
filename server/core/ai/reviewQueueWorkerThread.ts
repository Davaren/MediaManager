import { parentPort, workerData } from 'worker_threads';
import {
  buildReviewQueueFacesAsync,
  type ReviewQueueFacesBuildInput,
  type ReviewQueueWorkerMessage,
} from './reviewQueueBuild';

void (async () => {
  try {
    const items = await buildReviewQueueFacesAsync(
      workerData as ReviewQueueFacesBuildInput,
      async (batchItems, progress) => {
        if (batchItems.length > 0 || progress.phase !== 'done') {
          const message: ReviewQueueWorkerMessage = {
            type: 'batch',
            items: batchItems,
            progress,
          };
          parentPort?.postMessage(message);
        }
      },
    );
    const message: ReviewQueueWorkerMessage = { type: 'done', items };
    parentPort?.postMessage(message);
  } catch (err) {
    throw err;
  }
})();
