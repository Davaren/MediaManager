import { useEffect, useState } from 'react';
import { useViewport } from './useViewport';
import { usesStackNavigation } from '../platform';
import { contentNavigationRef, mobileNavigationRef } from '../navigation/navigationRef';

function readFocusedRoute(stackNav: boolean): string | null {
  const ref = stackNav ? mobileNavigationRef : contentNavigationRef;
  if (!ref.isReady()) return null;
  const state = ref.getRootState();
  const route = state.routes[state.index ?? 0];
  return route?.name ?? null;
}

/** True when the named content route is currently focused in the active navigator. */
export function useRouteFocused(routeName: string): boolean {
  const { layout } = useViewport();
  const stackNav = usesStackNavigation(layout);
  const [focused, setFocused] = useState(() => readFocusedRoute(stackNav) === routeName);

  useEffect(() => {
    const ref = stackNav ? mobileNavigationRef : contentNavigationRef;
    const sync = () => {
      const route = readFocusedRoute(stackNav);
      const nextFocused = route === routeName;
      setFocused(nextFocused);
    };

    sync();
    if (!ref.isReady()) {
      let attempts = 0;
      const retry = () => {
        sync();
        if (ref.isReady() || ++attempts >= 24) return;
        window.requestAnimationFrame(retry);
      };
      window.requestAnimationFrame(retry);
    }

    return ref.addListener('state', sync);
  }, [stackNav, routeName]);

  return focused;
}
