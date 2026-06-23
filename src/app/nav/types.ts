import type { AiHubTab } from '../../components/AiHubPanel';
import type { PhoneCategory } from '../../shared/types';
import type { ToolId } from './descriptions';

/** Segments in the drill-down path, e.g. [] | ['browse'] | ['browse', 'loc:abc'] */
export type NavPath = string[];

export type SettingsSection = 'general' | 'ai' | 'debug';

export type NavAction =
  | { type: 'menu'; path: NavPath }
  | { type: 'library'; locationId?: 'all' | string; title?: string }
  | { type: 'people'; tab?: AiHubTab; personId?: string }
  | { type: 'assistant' }
  | { type: 'tool'; tool: ToolId }
  | { type: 'settings'; section: SettingsSection }
  | { type: 'tasks' };

export type NavNode =
  | {
      kind: 'branch';
      id: string;
      label: string;
      description: string;
      path: NavPath;
      badge?: number;
    }
  | {
      kind: 'leaf';
      id: string;
      label: string;
      description: string;
      action: NavAction;
      badge?: number;
      badgeActive?: boolean;
      locationId?: string;
    };

export type PhoneBrowserParams = {
  locationId: string;
  category?: PhoneCategory;
  chatId?: number;
  itemId?: string;
  highlightMessageId?: number;
  title?: string;
};

export type MobileStackParamList = {
  NavMenu: { path: NavPath };
  Library: { locationId?: 'all' | string; title?: string };
  People: { tab?: AiHubTab; personId?: string };
  Tool: { tool: ToolId };
  Settings: { section: SettingsSection };
  Tasks: undefined;
  PhoneBrowser: PhoneBrowserParams;
};

export type ContentStackParamList = Omit<MobileStackParamList, 'NavMenu'>;

export type RootStackParamList = {
  Main: undefined;
};
