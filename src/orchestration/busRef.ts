import type { OrchestrationBus } from './bus';

export const orchestrationBusRef: { current: OrchestrationBus | null } = {
  current: null,
};

const readyListeners = new Set<() => void>();

export function subscribeOrchestrationBusReady(listener: () => void): () => void {
  readyListeners.add(listener);
  return () => readyListeners.delete(listener);
}

export function notifyOrchestrationBusReady(): void {
  for (const listener of readyListeners) {
    listener();
  }
}
