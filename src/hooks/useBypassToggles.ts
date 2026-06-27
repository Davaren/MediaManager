import { useCallback, useSyncExternalStore } from 'react';
import {
  isSubscriberSkipped,
  orchestrationBypassSnapshot,
  setSubscriberSkipped,
  subscribeBypassChange,
} from '../orchestration/bypass';
import { subscribeBypassChange as subscribeStartupBypassChange } from '../shared/bypassState';
import {
  enableNextDataLoad,
  setAllStartupBypass,
  setStartupBypass,
  startupBypassKeys,
  startupBypassSnapshot,
  type StartupBypassKey,
} from '../shared/startupBypass';

function useBypassSnapshot<T extends Record<string, boolean>>(
  subscribe: typeof subscribeBypassChange,
  getSnapshot: () => T,
): T {
  return useSyncExternalStore(subscribe, getSnapshot, getSnapshot);
}

/** Reactive read: returns true when the startup load path is allowed (not bypassed). */
export function useStartupBypassEnabled(key: StartupBypassKey): boolean {
  const snapshot = useBypassSnapshot(subscribeStartupBypassChange, startupBypassSnapshot);
  return !snapshot[key];
}

/** Reactive read: returns true when the orchestration subscriber is skipped. */
export function useOrchestrationSubscriberBypassed(subscriberId: string): boolean {
  const snapshot = useBypassSnapshot(subscribeBypassChange, orchestrationBypassSnapshot);
  return snapshot[`sub:${subscriberId}`] === true;
}

export function useStartupBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeStartupBypassChange, startupBypassSnapshot);

  const set = useCallback((key: StartupBypassKey, skip: boolean) => {
    setStartupBypass(key, skip);
  }, []);

  const setEnabled = useCallback((key: StartupBypassKey, enabled: boolean) => {
    setStartupBypass(key, !enabled);
  }, []);

  const setAll = useCallback((skip: boolean) => {
    setAllStartupBypass(skip);
  }, []);

  const setAllEnabled = useCallback((enabled: boolean) => {
    setAllStartupBypass(!enabled);
  }, []);

  const enableNext = useCallback(() => enableNextDataLoad(), []);

  return { snapshot, keys: startupBypassKeys(), set, setEnabled, setAll, setAllEnabled, enableNext };
}

/** Set orchestration subscriber bypass (checked = skip). */
export function useOrchestrationBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeBypassChange, orchestrationBypassSnapshot);

  const setSubscriber = useCallback((subscriberId: string, skip: boolean) => {
    setSubscriberSkipped(subscriberId, skip);
  }, []);

  return { snapshot, setSubscriber };
}

export { isSubscriberSkipped };
