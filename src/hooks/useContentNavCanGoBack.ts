import { useCallback, useSyncExternalStore } from 'react';
import { usesStackNavigation } from '../platform';
import { contentNavigationRef, mobileNavigationRef } from '../navigation/navigationRef';

function getCanGoBack(): boolean {
  const stackNav = usesStackNavigation();
  const ref = stackNav ? mobileNavigationRef : contentNavigationRef;
  return ref.isReady() ? ref.canGoBack() : false;
}

/** Back-stack state from React Navigation — does not subscribe to app session churn. */
export function useContentNavCanGoBack(): boolean {
  const stackNav = usesStackNavigation();
  const subscribe = useCallback((listener: () => void) => {
    const ref = stackNav ? mobileNavigationRef : contentNavigationRef;
    if (!ref.isReady()) return () => {};
    return ref.addListener('state', listener);
  }, [stackNav]);

  return useSyncExternalStore(subscribe, getCanGoBack, () => false);
}
