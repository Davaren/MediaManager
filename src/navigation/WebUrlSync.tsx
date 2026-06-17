import { useCallback, useEffect, useRef } from 'react';
import { useAppSession } from '../context/AppSessionContext';
import { useViewport } from '../hooks/useViewport';
import { usesStackNavigation } from '../platform';
import { isBrowser } from '../platform';
import type { NavPath } from '../app/nav/types';
import type { ToolId } from '../app/nav/descriptions';
import type { AiHubTab } from '../components/AiHubPanel';
import {
  buildAppPath,
  contentRouteToNavAction,
  parseAppPath,
  type AppContentRoute,
  type ParsedAppPath,
} from './linkingPaths';
import { navigateFromAction } from './navigateFromAction';
import { openAssistantOverlay } from './assistantOverlayRef';
import {
  contentNavigationRef,
  desktopMenuPathRef,
  desktopSetMenuPathRef,
  mobileNavigationRef,
} from './navigationRef';

function locationHasChildren(locations: { id: string; parentId?: string }[], id: string): boolean {
  return locations.some((loc) => loc.parentId === id);
}

function getContentFromRoute(
  route: { name: string; params?: object } | undefined,
): AppContentRoute | undefined {
  if (!route) return undefined;
  switch (route.name) {
    case 'Library':
      return {
        screen: 'Library',
        locationId: (route.params as { locationId?: string })?.locationId ?? 'all',
      };
    case 'People':
      return {
        screen: 'People',
        tab: (route.params as { tab?: AiHubTab })?.tab,
        personId: (route.params as { personId?: string })?.personId,
      };
    case 'Tool':
      return { screen: 'Tool', tool: (route.params as { tool: ToolId }).tool };
    case 'Settings':
      return {
        screen: 'Settings',
        section: (route.params as { section: 'general' | 'ai' }).section,
      };
    case 'Tasks':
      return { screen: 'Tasks' };
    case 'PhoneBrowser':
      return {
        screen: 'PhoneBrowser',
        locationId: (route.params as { locationId: string }).locationId,
      };
    default:
      return undefined;
  }
}

function getMobileMenuPath(): NavPath {
  if (!mobileNavigationRef.isReady()) return [];
  const state = mobileNavigationRef.getState();
  if (!state?.routes?.length) return [];
  for (let i = state.index; i >= 0; i--) {
    const route = state.routes[i];
    if (route?.name === 'NavMenu') {
      return (route.params as { path?: NavPath })?.path ?? [];
    }
  }
  return [];
}

function applyParsedPath(parsed: ParsedAppPath, stackNav: boolean): void {
  if (!stackNav) {
    desktopSetMenuPathRef.current?.(parsed.menuPath);
  }

  if (parsed.content) {
    if (parsed.content.screen === 'Assistant') {
      openAssistantOverlay();
      return;
    }
    const action = contentRouteToNavAction(parsed.content);
    if (stackNav && mobileNavigationRef.isReady()) {
      navigateFromAction(mobileNavigationRef as never, action);
      return;
    }
    if (contentNavigationRef.isReady()) {
      navigateFromAction(contentNavigationRef as never, action, { desktop: true });
    }
    return;
  }

  if (stackNav && mobileNavigationRef.isReady()) {
    mobileNavigationRef.navigate('NavMenu', { path: parsed.menuPath });
  }
}

function currentParsedPath(stackNav: boolean): ParsedAppPath {
  const menuPath = stackNav ? getMobileMenuPath() : desktopMenuPathRef.current;
  const content = stackNav
    ? getContentFromRoute(mobileNavigationRef.getCurrentRoute())
    : getContentFromRoute(contentNavigationRef.getCurrentRoute());
  return { menuPath, content };
}

function normalizeBrowserPath(pathname: string): string {
  const path = pathname.split('?')[0]?.split('#')[0] ?? '';
  return path.replace(/\/+$/, '') || '/';
}

/** Sync browser URL with navigation state on web. */
export default function WebUrlSync() {
  const { locations } = useAppSession();
  const { layout } = useViewport();
  const stackNav = usesStackNavigation(layout);
  const applyingUrlRef = useRef(false);
  const lastPathRef = useRef<string | null>(null);

  const applyUrl = useCallback(
    (pathname: string) => {
      applyingUrlRef.current = true;
      const parsed = parseAppPath(pathname, {
        locationHasChildren: (id) => locationHasChildren(locations, id),
      });
      applyParsedPath(parsed, stackNav);
      window.requestAnimationFrame(() => {
        applyingUrlRef.current = false;
      });
    },
    [locations, stackNav],
  );

  const syncUrlFromNavigation = useCallback(() => {
    if (!isBrowser() || applyingUrlRef.current) return;
    const parsed = currentParsedPath(stackNav);
    const nextPath = buildAppPath(parsed);
    if (nextPath === lastPathRef.current) return;
    lastPathRef.current = nextPath;
    const current = normalizeBrowserPath(window.location.pathname);
    if (current === nextPath) return;
    window.history.pushState({ mmNav: true }, '', nextPath);
  }, [stackNav]);

  useEffect(() => {
    if (!isBrowser()) return undefined;
    lastPathRef.current = normalizeBrowserPath(window.location.pathname);
    const timer = window.setTimeout(() => applyUrl(window.location.pathname), 0);
    return () => window.clearTimeout(timer);
  }, [applyUrl]);

  useEffect(() => {
    if (!isBrowser()) return undefined;
    const onPopState = () => {
      lastPathRef.current = normalizeBrowserPath(window.location.pathname);
      applyUrl(window.location.pathname);
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, [applyUrl]);

  useEffect(() => {
    if (!isBrowser()) return undefined;
    const unsubs: (() => void)[] = [];
    const attach = () => {
      if (mobileNavigationRef.isReady() && !unsubs.length) {
        unsubs.push(mobileNavigationRef.addListener('state', syncUrlFromNavigation));
      }
      if (contentNavigationRef.isReady()) {
        const hasContent = unsubs.length > 1;
        if (!hasContent) {
          unsubs.push(contentNavigationRef.addListener('state', syncUrlFromNavigation));
        }
      }
    };
    attach();
    const interval = window.setInterval(attach, 400);
    return () => {
      window.clearInterval(interval);
      unsubs.forEach((u) => u());
    };
  }, [syncUrlFromNavigation]);

  return null;
}
