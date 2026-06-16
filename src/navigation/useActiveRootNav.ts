import { useEffect, useState } from 'react';
import type { RootNavSection } from './navigateFromAction';
import { mobileNavigationRef } from './navigationRef';

function routeToSection(route: { name: string; params?: object } | undefined): RootNavSection {
  if (!route) return 'people';

  switch (route.name) {
    case 'People':
      return 'people';
    case 'Library':
    case 'PhoneBrowser':
      return 'browse';
    case 'Tool':
      return 'tools';
    case 'Settings':
      return 'settings';
    case 'Tasks':
      return 'tasks';
    case 'NavMenu': {
      const path = (route.params as { path?: string[] } | undefined)?.path ?? [];
      if (path[0] === 'tools') return 'tools';
      if (path[0] === 'settings') return 'settings';
      return 'browse';
    }
    default:
      return 'people';
  }
}

function readActiveSection(): RootNavSection {
  if (!mobileNavigationRef.isReady()) return 'people';
  const state = mobileNavigationRef.getState();
  const route = state?.routes[state.index ?? 0];
  return routeToSection(route);
}

/** Active root tab for mobile bottom nav — uses navigation ref (not useNavigationState). */
export function useActiveRootNav(): RootNavSection {
  const [active, setActive] = useState<RootNavSection>(readActiveSection);

  useEffect(() => {
    const sync = () => setActive(readActiveSection());
    let unsub: (() => void) | undefined;
    let interval: ReturnType<typeof window.setInterval> | undefined;

    const attach = () => {
      if (!mobileNavigationRef.isReady()) return false;
      unsub = mobileNavigationRef.addListener('state', sync);
      sync();
      return true;
    };

    if (!attach()) {
      interval = window.setInterval(() => {
        if (attach() && interval !== undefined) {
          window.clearInterval(interval);
          interval = undefined;
        }
      }, 50);
    }

    return () => {
      if (interval !== undefined) window.clearInterval(interval);
      unsub?.();
    };
  }, []);

  return active;
}
