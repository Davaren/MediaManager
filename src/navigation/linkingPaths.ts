import type { AiHubTab } from '../components/AiHubPanel';
import type { ToolId } from '../app/nav/descriptions';
import type { NavPath, SettingsSection } from '../app/nav/types';

export type AppContentRoute =
  | { screen: 'Library'; locationId: 'all' | string; title?: string }
  | { screen: 'People'; tab?: AiHubTab; personId?: string }
  | { screen: 'Assistant' }
  | { screen: 'Tool'; tool: ToolId }
  | { screen: 'Settings'; section: SettingsSection }
  | { screen: 'Tasks' }
  | { screen: 'PhoneBrowser'; locationId: string; category?: string; chatId?: string; itemId?: string; highlightMessageId?: string };

export type ParsedAppPath = {
  menuPath: NavPath;
  content?: AppContentRoute;
};

export type ParseAppPathContext = {
  locationHasChildren?: (locationId: string) => boolean;
};

const PEOPLE_TABS = new Set<AiHubTab>(['people', 'analyze', 'review', 'generate']);
const TOOL_IDS = new Set<ToolId>(['edit', 'repair', 'straighten', 'duplicates', 'organize', 'analyze', 'embed-metadata', 'phone-backup-export']);
const SETTINGS_SECTIONS = new Set<SettingsSection>(['general', 'ai', 'debug']);

function normalizePathname(pathname: string): string {
  const path = pathname.split('?')[0]?.split('#')[0] ?? '';
  return path.replace(/\/+$/, '') || '/';
}

/** Parse a browser pathname into menu drill path and optional content screen. */
export function parseAppPath(
  pathname: string,
  ctx: ParseAppPathContext = {},
): ParsedAppPath {
  const queryString = pathname.includes('?') ? (pathname.split('?')[1]?.split('#')[0] ?? '') : '';
  const normalized = normalizePathname(pathname);
  if (normalized === '/') {
    return { menuPath: [], content: { screen: 'Library', locationId: 'all', title: 'All' } };
  }

  const segments = normalized.replace(/^\//, '').split('/').filter(Boolean);
  const [root, ...rest] = segments;

  switch (root) {
    case 'browse': {
      if (rest.length === 0) {
        return { menuPath: ['browse'] };
      }

      const [first, second] = rest;
      const locationId = first === 'all' ? 'all' : first;

      if (locationId === 'all') {
        return {
          menuPath: ['browse'],
          content: { screen: 'Library', locationId: 'all', title: 'All' },
        };
      }

      if (rest.length === 1) {
        const hasChildren = ctx.locationHasChildren?.(locationId) ?? false;
        if (hasChildren) {
          return { menuPath: ['browse', `loc:${locationId}`] };
        }
        return {
          menuPath: ['browse'],
          content: { screen: 'Library', locationId },
        };
      }

      const parentId = first;
      const childId = second;
      return {
        menuPath: ['browse', `loc:${parentId}`],
        content: { screen: 'Library', locationId: childId },
      };
    }
    case 'people': {
      const maybeTab = rest[0] as AiHubTab | undefined;
      if (maybeTab && PEOPLE_TABS.has(maybeTab)) {
        return {
          menuPath: [],
          content: {
            screen: 'People',
            tab: maybeTab,
            personId: rest[1],
          },
        };
      }
      return { menuPath: [], content: { screen: 'People' } };
    }
    case 'assistant':
      return { menuPath: [], content: { screen: 'Assistant' } };
    case 'tools': {
      const tool = (rest[0] ?? 'edit') as ToolId;
      return {
        menuPath: [],
        content: { screen: 'Tool', tool: TOOL_IDS.has(tool) ? tool : 'edit' },
      };
    }
    case 'settings': {
      const raw = rest[0] ?? 'general';
      const section = (raw === 'cache' ? 'general' : raw) as SettingsSection;
      return {
        menuPath: ['settings'],
        content: {
          screen: 'Settings',
          section: SETTINGS_SECTIONS.has(section) ? section : 'general',
        },
      };
    }
    case 'tasks':
      return { menuPath: [], content: { screen: 'Tasks' } };
    case 'phone': {
      const locationId = rest[0];
      if (!locationId) return { menuPath: [] };
      const category = rest[1];
      const params = new URLSearchParams(queryString);
      const chatId = params.get('chatId') ?? undefined;
      const itemId = params.get('itemId') ?? undefined;
      const highlightMessageId = params.get('highlightMessageId') ?? undefined;
      return {
        menuPath: [],
        content: {
          screen: 'PhoneBrowser',
          locationId,
          category,
          chatId,
          itemId,
          highlightMessageId,
        },
      };
    }
    default:
      return { menuPath: [] };
  }
}

/** Build a browser pathname from menu path and optional content screen. */
export function buildAppPath(parsed: ParsedAppPath): string {
  const { menuPath, content } = parsed;

  if (content) {
    switch (content.screen) {
      case 'Library': {
        const loc = content.locationId === 'all' ? 'all' : content.locationId;
        return `/browse/${loc}`;
      }
      case 'People': {
        if (content.tab && content.tab !== 'people') {
          return content.personId
            ? `/people/${content.tab}/${content.personId}`
            : `/people/${content.tab}`;
        }
        return content.personId ? `/people/people/${content.personId}` : '/people';
      }
      case 'Assistant':
        return '/assistant';
      case 'Tool':
        return `/tools/${content.tool}`;
      case 'Settings':
        return `/settings/${content.section}`;
      case 'Tasks':
        return '/tasks';
      case 'PhoneBrowser': {
        const base = `/phone/${content.locationId}`;
        const path = content.category ? `${base}/${content.category}` : base;
        const params = new URLSearchParams();
        if (content.chatId) params.set('chatId', content.chatId);
        if (content.itemId) params.set('itemId', content.itemId);
        if (content.highlightMessageId) params.set('highlightMessageId', content.highlightMessageId);
        const qs = params.toString();
        return qs ? `${path}?${qs}` : path;
      }
    }
  }

  if (menuPath.length === 0) return '/browse';
  if (menuPath.length === 1) return `/${menuPath[0]}`;

  if (menuPath[0] === 'browse') {
    const locSeg = [...menuPath].reverse().find((s) => s.startsWith('loc:'));
    if (locSeg) return `/browse/${locSeg.slice(4)}`;
    return '/browse';
  }

  return `/${menuPath.join('/')}`;
}

export function contentRouteToNavAction(
  content: AppContentRoute,
): import('../app/nav/types').NavAction {
  switch (content.screen) {
    case 'Library':
      return {
        type: 'library',
        locationId: content.locationId,
        title: content.title,
      };
    case 'People':
      return { type: 'people', tab: content.tab, personId: content.personId };
    case 'Assistant':
      return { type: 'assistant' };
    case 'Tool':
      return { type: 'tool', tool: content.tool };
    case 'Settings':
      return { type: 'settings', section: content.section };
    case 'Tasks':
      return { type: 'tasks' };
    default:
      return { type: 'library', locationId: 'all', title: 'All' };
  }
}
