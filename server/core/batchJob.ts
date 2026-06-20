import { applySemaphoreLimits } from './semaphore';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { runPool } from './workPool';

export interface BatchJobProgress {
  done: number;
  total: number;
  label?: string;
}

export interface RunBatchJobOptions<TItem, TResult> {
  items: TItem[];
  concurrencyKey: keyof ReturnType<typeof getPerformanceLimits>;
  processItem: (item: TItem, index: number) => Promise<TResult>;
  onProgress?: (progress: BatchJobProgress) => void;
  isCancelled?: () => boolean;
  progressLabel?: string;
}

/** Shared batch job skeleton: limits → pool → progress callbacks. */
export async function runBatchJob<TItem, TResult>({
  items,
  concurrencyKey,
  processItem,
  onProgress,
  isCancelled,
  progressLabel = 'Processing',
}: RunBatchJobOptions<TItem, TResult>): Promise<TResult[]> {
  const limits = getPerformanceLimits();
  applySemaphoreLimits(limits);
  const concurrency = limits[concurrencyKey] as number;

  onProgress?.({ done: 0, total: items.length, label: progressLabel });

  const results = await runPool(items, concurrency, processItem, {
    isCancelled,
    onItemDone: (done, total) => {
      onProgress?.({ done, total, label: progressLabel });
    },
  });

  onProgress?.({ done: items.length, total: items.length, label: 'Done' });
  return results;
}
