import type { NavigationProp } from '@react-navigation/native';
import type { NavAction } from '../app/nav/types';
import type { ContentStackParamList, MobileStackParamList } from '../app/nav/types';
import { contentNavigationRef } from './navigationRef';

type AnyNav = NavigationProp<MobileStackParamList & ContentStackParamList>;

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

export function navigateToLibrary(
  locationId: 'all' | string = 'all',
  title?: string,
): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('Library', { locationId, title });
  }
}

export function navigateToPeople(tab: 'people' | 'analyze' | 'review' = 'people'): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('People', { tab });
  }
}

export function navigateToTool(tool: 'edit' | 'duplicates' | 'organize' | 'repair'): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('Tool', { tool });
  }
}

export function navigateToPhoneBrowser(
  params: ContentStackParamList['PhoneBrowser'],
): void {
  if (contentNavigationRef.isReady()) {
    contentNavigationRef.navigate('PhoneBrowser', params);
  }
}
