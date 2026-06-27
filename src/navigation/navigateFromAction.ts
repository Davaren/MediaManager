import type { NavigationProp } from '@react-navigation/native';
import { CommonActions } from '@react-navigation/native';
import type { NavAction } from '@shell/nav/types';
import type { ToolId } from '@shell/nav/descriptions';
import type { ContentStackParamList, MobileStackParamList } from '@shell/nav/types';
import { openAssistantOverlay } from './assistantOverlayRef';
import { contentNavigationRef, mobileNavigationRef } from './navigationRef';

type AnyNav = NavigationProp<MobileStackParamList & ContentStackParamList>;

export type RootNavSection = 'people' | 'browse' | 'tools' | 'settings' | 'tasks';

export function navigateFromAction(
  navigation: AnyNav,
  action: NavAction,
  opts?: { desktop?: boolean },
): void {
  switch (action.type) {
    case 'menu':
      if (opts?.desktop) return;
      navigation.navigate('NavMenu', { path: action.path });
      break;
    case 'library': {
      const params = { locationId: action.locationId ?? 'all', title: action.title };
      if (opts?.desktop && contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('Library', params);
        return;
      }
      navigation.navigate('Library', params);
      break;
    }
    case 'people':
      if (opts?.desktop && contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('People', {
          tab: action.tab ?? 'people',
          personId: action.personId,
        });
        return;
      }
      navigation.navigate('People', {
        tab: action.tab ?? 'people',
        personId: action.personId,
      });
      break;
    case 'assistant':
      openAssistantOverlay();
      break;
    case 'tool':
      if (opts?.desktop && contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('Tool', { tool: action.tool });
        return;
      }
      navigation.navigate('Tool', { tool: action.tool });
      break;
    case 'settings':
      if (opts?.desktop && contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('Settings', { section: action.section });
        return;
      }
      navigation.navigate('Settings', { section: action.section });
      break;
    case 'tasks':
      if (opts?.desktop && contentNavigationRef.isReady()) {
        contentNavigationRef.navigate('Tasks');
        return;
      }
      navigation.navigate('Tasks');
      break;
  }
}

export function navigateLibrary(
  locationId: 'all' | string = 'all',
  title?: string,
  stackNavLayout = false,
): void {
  const params = { locationId, title };
  if (stackNavLayout && mobileNavigationRef.isReady()) {
    mobileNavigationRef.navigate('Library', params);
    return;
  }
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('Library', params);
  }
}

export function navigateToLibrary(
  locationId: 'all' | string = 'all',
  title?: string,
): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('Library', { locationId, title });
  }
}

export function navigateToPeople(tab: 'people' | 'analyze' | 'review' = 'people'): void {
  if (mobileNavigationRef.isReady()) {
    mobileNavigationRef.navigate('People', { tab });
    return;
  }
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('People', { tab });
  }
}

function rootSectionRoute(section: RootNavSection): {
  name: keyof MobileStackParamList;
  params?: object;
} {
  switch (section) {
    case 'people':
      return { name: 'People', params: { tab: 'people' } };
    case 'browse':
      return { name: 'NavMenu', params: { path: ['browse'] } };
    case 'tools':
      return { name: 'NavMenu', params: { path: ['tools'] } };
    case 'settings':
      return { name: 'NavMenu', params: { path: ['settings'] } };
    case 'tasks':
      return { name: 'Tasks' };
  }
}

export function navigateToRootSection(
  section: RootNavSection,
  navigation?: NavigationProp<MobileStackParamList>,
): void {
  const route = rootSectionRoute(section);

  if (navigation) {
    navigation.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [route as never],
      }),
    );
    return;
  }

  if (mobileNavigationRef.isReady()) {
    mobileNavigationRef.dispatch(
      CommonActions.reset({
        index: 0,
        routes: [route as never],
      }),
    );
    return;
  }

  if (!contentNavigationRef.isReady()) return;

  switch (section) {
    case 'people':
      contentNavigationRef.navigate('People', { tab: 'people' });
      break;
    case 'browse':
      contentNavigationRef.navigate('Library', { locationId: 'all', title: 'All' });
      break;
    case 'tools':
      contentNavigationRef.navigate('Tool', { tool: 'edit' });
      break;
    case 'settings':
      contentNavigationRef.navigate('Settings', { section: 'general' });
      break;
    case 'tasks':
      contentNavigationRef.navigate('Tasks');
      break;
  }
}

export function navigateToTool(tool: ToolId): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('Tool', { tool });
  }
}

/** Navigate from a nav action, retrying until a navigation container is ready. */
export function navigateFromActionWithRetry(
  action: NavAction,
  opts?: { stackNavLayout?: boolean },
): void {
  const tryNavigate = (): boolean => {
    if (opts?.stackNavLayout && mobileNavigationRef.isReady()) {
      navigateFromAction(mobileNavigationRef as never, action);
      return true;
    }
    if (contentNavigationRef.isReady()) {
      navigateFromAction(contentNavigationRef as never, action, { desktop: true });
      return true;
    }
    return false;
  };

  if (tryNavigate()) return;

  let attempts = 0;
  const retry = () => {
    if (tryNavigate() || ++attempts >= 24) return;
    window.requestAnimationFrame(retry);
  };
  window.requestAnimationFrame(retry);
}

export function navigateToPhoneBrowser(
  params: ContentStackParamList['PhoneBrowser'],
): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('PhoneBrowser', params);
  }
}
