/** Run async work in batches, yielding to the event loop between each batch. */
export async function runDeferredBatches<T>(
  items: readonly T[],
  batchSize: number,
  processBatch: (batch: readonly T[]) => Promise<void>,
): Promise<void> {
  for (let index = 0; index < items.length; index += batchSize) {
    const batch = items.slice(index, index + batchSize);
    await processBatch(batch);
    await new Promise<void>((resolve) => setImmediate(resolve));
  }
}
