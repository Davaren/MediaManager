import type { OrchestrationBus } from '../bus';

/** Task progress / completion subscribers — populated incrementally. */
export function registerTaskSubscribers(_bus: OrchestrationBus): () => void {
  return () => {};
}
