import { createMutableBypass, subscribeBypassChange } from '../shared/bypassState';

/** Checked = skip / disabled (matches existing debug convention). */
const DEFAULT_BYPASS: Record<string, boolean> = {};

const store = createMutableBypass(DEFAULT_BYPASS);

export function publisherBypassKey(id: string): string {
  return `pub:${id}`;
}

export function subscriberBypassKey(id: string): string {
  return `sub:${id}`;
}

export function isPublisherSkipped(id: string): boolean {
  return store.bypass(publisherBypassKey(id));
}

export function isSubscriberSkipped(id: string): boolean {
  return store.bypass(subscriberBypassKey(id));
}

export function setPublisherSkipped(id: string, skipped: boolean): void {
  store.set(publisherBypassKey(id), skipped);
}

export function setSubscriberSkipped(id: string, skipped: boolean): void {
  store.set(subscriberBypassKey(id), skipped);
}

export function orchestrationBypassSnapshot(): Record<string, boolean> {
  return store.snapshot();
}

export function ensureBypassKeys(ids: string[], kind: 'pub' | 'sub'): void {
  for (const id of ids) {
    const key = kind === 'pub' ? publisherBypassKey(id) : subscriberBypassKey(id);
    if (!(key in store.snapshot())) {
      store.set(key, false);
    }
  }
}

export function setAllOrchestrationBypass(skipped: boolean, keys: string[]): void {
  for (const key of keys) {
    store.set(key, skipped);
  }
}

export function resetAllOrchestrationBypass(): void {
  for (const key of store.keys()) {
    store.set(key, false);
  }
}

export { store as orchestrationBypassStore, subscribeBypassChange };
