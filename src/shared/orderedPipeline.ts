/** Run compute with bounded concurrency; store each result in strict index order as soon as ready. */
export async function runOrderedPipeline<T, R>(
  items: T[],
  concurrency: number,
  compute: (item: T, index: number) => Promise<R>,
  store: (result: R, index: number) => Promise<void>,
  options?: {
    isCancelled?: () => boolean;
    onComputeStarted?: (index: number, total: number) => void;
  },
): Promise<void> {
  if (items.length === 0) return;

  const limit = Math.max(1, concurrency);
  const pending = new Map<number, R>();
  let nextStoreIndex = 0;
  let nextComputeIndex = 0;

  const drainStore = async (): Promise<void> => {
    while (pending.has(nextStoreIndex)) {
      const result = pending.get(nextStoreIndex)!;
      pending.delete(nextStoreIndex);
      await store(result, nextStoreIndex);
      nextStoreIndex++;
    }
  };

  let storeChain: Promise<void> = Promise.resolve();
  const enqueueStore = (): Promise<void> => {
    storeChain = storeChain.then(() => drainStore());
    return storeChain;
  };

  async function worker(): Promise<void> {
    while (true) {
      if (options?.isCancelled?.()) return;

      const index = nextComputeIndex++;
      if (index >= items.length) return;

      options?.onComputeStarted?.(index, items.length);

      const result = await compute(items[index]!, index);
      pending.set(index, result);
      await enqueueStore();
    }
  }

  const workers = Array.from({ length: Math.min(limit, items.length) }, () => worker());
  await Promise.all(workers);
  await storeChain;
}
