import { useCallback, useSyncExternalStore } from 'react';
import {
  isSubscriberSkipped,
  orchestrationBypassSnapshot,
  setSubscriberSkipped,
  subscribeBypassChange,
} from '../orchestration/bypass';
import { subscribeBypassChange as subscribeStartupBypassChange } from '../shared/bypassState';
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
  const snapshot = useBypassSnapshot(subscribeStartupBypassChange, startupBypassSnapshot);
  return !snapshot[key];
}

const LEGACY_SUBSCRIBER_MAP: Record<string, string> = {
  photoCatalogSync: 'photoCatalogSync',
  libraryGridRefresh: 'libraryGridDelta',
  libraryGridDelta: 'libraryGridDelta',
  aiDataSync: 'aiDataSync',
  locationCounts: 'locationCounts',
  reviewStats: 'reviewStats',
  people: 'peopleList',
  personDetailPhotos: 'personDetailPhotos',
  reviewQueue: 'reviewQueue',
  faceOverlay: 'faceOverlayReload',
  settings: 'settingsRefetch',
  gridBootstrap: 'gridBootstrap',
  gridWindowFetch: 'gridWindowFetch',
  gridEviction: 'gridEviction',
  sourceScanBootstrap: 'libraryGridBootstrapOnScan',
  gridSelection: 'selectionLookup',
  previewPanel: 'previewPanelLoads',
};

/** Reactive read: returns true when the orchestration subscriber is skipped. */
export function useOrchestrationSubscriberBypassed(subscriberId: string): boolean {
  const snapshot = useBypassSnapshot(subscribeBypassChange, orchestrationBypassSnapshot);
  return snapshot[`sub:${subscriberId}`] === true;
}

/** @deprecated Use useOrchestrationSubscriberBypassed with registry subscriber id. */
export function useRefreshBypassed(key: string): boolean {
  const subscriberId = LEGACY_SUBSCRIBER_MAP[key] ?? key;
  return useOrchestrationSubscriberBypassed(subscriberId);
}

export function useStartupBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeStartupBypassChange, startupBypassSnapshot);

  const set = useCallback((key: StartupBypassKey, skip: boolean) => {
    setStartupBypass(key, skip);
  }, []);

  const setAll = useCallback((skip: boolean) => {
    setAllStartupBypass(skip);
  }, []);

  return { snapshot, keys: startupBypassKeys(), set, setAll };
}

/** Set orchestration subscriber bypass (checked = skip). */
export function useOrchestrationBypassToggles() {
  const snapshot = useBypassSnapshot(subscribeBypassChange, orchestrationBypassSnapshot);

  const setSubscriber = useCallback((subscriberId: string, skip: boolean) => {
    setSubscriberSkipped(subscriberId, skip);
  }, []);

  return { snapshot, setSubscriber };
}

/** @deprecated Orchestration debug panel uses useOrchestrationBypass from OrchestrationProvider. */
export function useRefreshBypassToggles() {
  return useOrchestrationBypassToggles();
}

export { isSubscriberSkipped };
