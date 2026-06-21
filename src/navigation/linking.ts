import type { LinkingOptions } from '@react-navigation/native';
import type { ToolId } from '../app/nav/descriptions';
import { isBrowser } from '../platform';
import type { MobileStackParamList } from '../app/nav/types';
import { buildAppPath, parseAppPath } from './linkingPaths';

export function getWebLinking(): LinkingOptions<MobileStackParamList> | undefined {
  if (!isBrowser()) return undefined;

  return {
    prefixes: [window.location.origin],
    config: {
      screens: {
        NavMenu: '',
        Library: 'browse/:locationId?',
        People: 'people/:tab?',
        Tool: 'tools/:tool',
        Settings: 'settings/:section',
        Tasks: 'tasks',
        PhoneBrowser: 'phone/:locationId/:category?',
      },
    },
    getPathFromState(state, _options) {
      if (!state?.routes?.length) return '/browse';
      const route = state.routes[state.index ?? 0];
      if (!route) return '/browse';

      const menuPath =
        route.name === 'NavMenu'
          ? ((route.params as { path?: string[] })?.path ?? [])
          : [];

      if (route.name === 'NavMenu') {
        return buildAppPath({ menuPath });
      }

      const contentMap: Record<string, Parameters<typeof buildAppPath>[0]['content']> = {
        Library: {
          screen: 'Library',
          locationId: (route.params as { locationId?: string })?.locationId ?? 'all',
        },
        People: { screen: 'People', tab: (route.params as { tab?: 'people' | 'analyze' | 'review' })?.tab },
        Tool: { screen: 'Tool', tool: (route.params as { tool: ToolId }).tool },
        Settings: {
          screen: 'Settings',
          section: (route.params as { section: 'general' | 'ai' }).section,
        },
        Tasks: { screen: 'Tasks' },
        PhoneBrowser: {
          screen: 'PhoneBrowser',
          locationId: (route.params as { locationId: string }).locationId,
          category: (route.params as { category?: string }).category,
          chatId:
            (route.params as { chatId?: number }).chatId != null
              ? String((route.params as { chatId?: number }).chatId)
              : undefined,
          itemId: (route.params as { itemId?: string }).itemId,
          highlightMessageId:
            (route.params as { highlightMessageId?: number }).highlightMessageId != null
              ? String((route.params as { highlightMessageId?: number }).highlightMessageId)
              : undefined,
        },
      };

      const content = contentMap[route.name];
      return buildAppPath({ menuPath, content });
    },
    getStateFromPath(path, _options) {
      const parsed = parseAppPath(path);
      const routes: { name: keyof MobileStackParamList; params?: object }[] = [];

      if (parsed.menuPath.length > 0) {
        routes.push({ name: 'NavMenu', params: { path: parsed.menuPath } });
      }

      if (parsed.content) {
        switch (parsed.content.screen) {
          case 'Library':
            routes.push({
              name: 'Library',
              params: { locationId: parsed.content.locationId, title: parsed.content.title },
            });
            break;
          case 'People':
            routes.push({
              name: 'People',
              params: { tab: parsed.content.tab, personId: parsed.content.personId },
            });
            break;
          case 'Tool':
            routes.push({ name: 'Tool', params: { tool: parsed.content.tool } });
            break;
          case 'Settings':
            routes.push({ name: 'Settings', params: { section: parsed.content.section } });
            break;
          case 'Tasks':
            routes.push({ name: 'Tasks' });
            break;
          case 'PhoneBrowser':
            routes.push({
              name: 'PhoneBrowser',
              params: {
                locationId: parsed.content.locationId,
                category: parsed.content.category as import('../shared/types').PhoneCategory | undefined,
                chatId: parsed.content.chatId ? Number(parsed.content.chatId) : undefined,
                itemId: parsed.content.itemId,
                highlightMessageId: parsed.content.highlightMessageId
                  ? Number(parsed.content.highlightMessageId)
                  : undefined,
              },
            });
            break;
        }
      }

      if (routes.length === 0) {
        routes.push({ name: 'Library', params: { locationId: 'all' } });
      }

      return {
        routes,
        index: routes.length - 1,
      } as never;
    },
  };
}
