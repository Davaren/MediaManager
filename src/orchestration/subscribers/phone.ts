import type { OrchestrationBus } from '../bus';

/** Phone browser subscribers — populated in Phase 2 if needed. */
export function registerPhoneSubscribers(_bus: OrchestrationBus): () => void {
  return () => {};
}
