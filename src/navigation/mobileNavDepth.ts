const MOBILE_CONTENT_SCREENS = new Set(['Library', 'Tool', 'Settings', 'PhoneBrowser']);

type StackRoute = {
  name: string;
  params?: object;
};

export type MobileStackSnapshot = {
  index?: number;
  routes: StackRoute[];
};

function navMenuPath(route: StackRoute | undefined): string[] {
  return (route?.params as { path?: string[] } | undefined)?.path ?? [];
}

/**
 * True when the mobile stack is at a root section (bottom tab) — no back to a parent menu.
 * Deeper drill-in (browse sub-locations, person detail, etc.) returns false.
 */
export function isMobileFirstLevelStackState(state: MobileStackSnapshot | undefined): boolean {
  if (!state?.routes.length) return false;

  const routes = state.routes;
  const index = state.index ?? routes.length - 1;
  const current = routes[index];
  if (!current) return false;

  if (routes.length === 1) {
    if (current.name === 'NavMenu') return navMenuPath(current).length <= 1;
    return current.name === 'People' || current.name === 'Tasks';
  }

  if (routes.length === 2) {
    const first = routes[0];
    if (first.name === 'NavMenu' && MOBILE_CONTENT_SCREENS.has(current.name)) {
      return navMenuPath(first).length <= 1;
    }
  }

  return false;
}
