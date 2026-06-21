import { useCallback, useSyncExternalStore } from 'react';
import { subscribeBypassChange } from '../shared/bypassState';
import {
  refreshBypassKeys,
  refreshBypassSnapshot,
  setAllRefreshBypass,
  setRefreshBypass,
  type RefreshBypassKey,
} from '../shared/refreshBypass';
import {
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
  const snapshot = useBypassSnapshot(subscribeBypassChange, startupBypassSnapshot);
  return !snapshot[key];
}

/** Reactive read: returns true when the refresh path is skipped. */
export function useRefreshBypassed(key: RefreshBypassKey): boolean {
  const snapshot = useBypassSnapshot(subscribeBypassChange, refreshBypassSnapshot);
  return snapshot[key];
}

export function useStartupBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeBypassChange, startupBypassSnapshot);

  const set = useCallback((key: StartupBypassKey, skip: boolean) => {
    setStartupBypass(key, skip);
  }, []);

  const setAll = useCallback((skip: boolean) => {
    setAllStartupBypass(skip);
  }, []);

  return { snapshot, keys: startupBypassKeys(), set, setAll };
}

export function useRefreshBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeBypassChange, refreshBypassSnapshot);

  const set = useCallback((key: RefreshBypassKey, skip: boolean) => {
    setRefreshBypass(key, skip);
  }, []);

  const setAll = useCallback((skip: boolean) => {
    setAllRefreshBypass(skip);
  }, []);

  return { snapshot, keys: refreshBypassKeys(), set, setAll };
}
