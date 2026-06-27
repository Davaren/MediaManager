import type { StartupBypassKey } from './startupBypass';

/** Feature modules under `src/modules/<id>/`. */
export type FeatureModuleId =
  | 'library'
  | 'people'
  | 'phone'
  | 'editor'
  | 'tools'
  | 'assistant'
  | 'settings';

/** Runtime owner for startup loads, orchestration subscribers, and debug labels. */
export type ModuleOwnerId = FeatureModuleId | 'shell' | 'kernel' | 'server' | 'orchestration';

export interface AppLayerRow {
  id: string;
  label: string;
  path: string;
  alias?: string;
  role: string;
}

export interface FeatureModuleRow {
  id: FeatureModuleId;
  label: string;
  clientPath: string;
  serverRoutes?: string;
  role: string;
}

export const APP_LAYERS: AppLayerRow[] = [
  {
    id: 'shared',
    label: 'Shared',
    path: 'src/shared/',
    alias: '@shared/*',
    role: 'Types, API contract, parsers — no feature UI',
  },
  {
    id: 'kernel',
    label: 'Kernel',
    path: 'src/kernel/',
    alias: '@kernel/*',
    role: 'Cross-feature runtime (media host, photo cache, library grid)',
  },
  {
    id: 'modules',
    label: 'Modules',
    path: 'src/modules/<name>/',
    alias: '@modules/*',
    role: 'Vertical features — public API via index.ts only',
  },
  {
    id: 'shell',
    label: 'Shell',
    path: 'src/shell/',
    alias: '@shell/*',
    role: 'Bootstrap, session, AppContent composition',
  },
  {
    id: 'navigation',
    label: 'Navigation',
    path: 'src/navigation/',
    role: 'Route shells — screens import @modules/* only',
  },
  {
    id: 'orchestration',
    label: 'Orchestration',
    path: 'src/orchestration/',
    role: 'Event bus; module bus subscribers in modules/<name>/orchestration/busSubscribers.ts',
  },
];

export const FEATURE_MODULES: FeatureModuleRow[] = [
  {
    id: 'library',
    label: 'Library',
    clientPath: 'src/modules/library/',
    serverRoutes: 'server/routes/photos.ts, locations.ts',
    role: 'Grid, search, locations scope, library session',
  },
  {
    id: 'people',
    label: 'People',
    clientPath: 'src/modules/people/',
    serverRoutes: 'server/routes/people.ts, ai.ts',
    role: 'AI hub, faces, review queue, character sheets',
  },
  {
    id: 'phone',
    label: 'Phone',
    clientPath: 'src/modules/phone/',
    serverRoutes: 'server/routes/phone.ts',
    role: 'Backup browser and phone media panes',
  },
  {
    id: 'editor',
    label: 'Editor',
    clientPath: 'src/modules/editor/',
    serverRoutes: 'server/routes/editor.ts',
    role: 'Non-destructive photo editor',
  },
  {
    id: 'tools',
    label: 'Tools',
    clientPath: 'src/modules/tools/',
    serverRoutes: 'server/routes/tools.ts',
    role: 'Duplicates, organize, repair, wizards',
  },
  {
    id: 'assistant',
    label: 'Assistant',
    clientPath: 'src/modules/assistant/',
    serverRoutes: 'server/routes/assistant.ts',
    role: 'Library assistant drawer and NL routing',
  },
  {
    id: 'settings',
    label: 'Settings',
    clientPath: 'src/modules/settings/',
    serverRoutes: 'server/routes/settings.ts',
    role: 'General, AI, and debug settings UI',
  },
];

export const MODULE_OWNER_LABELS: Record<ModuleOwnerId, string> = {
  shell: 'Shell',
  kernel: 'Kernel',
  server: 'Server',
  orchestration: 'Orchestration',
  library: 'Library',
  people: 'People',
  phone: 'Phone',
  editor: 'Editor',
  tools: 'Tools',
  assistant: 'Assistant',
  settings: 'Settings',
};

/** Which module owns each startup data-load bypass key (debug panel). */
export const STARTUP_LOAD_OWNER: Record<StartupBypassKey, ModuleOwnerId> = {
  settings: 'settings',
  locationCounts: 'library',
  libraryPhotos: 'library',
  locations: 'shell',
  metadata: 'server',
  thumbPregen: 'server',
  people: 'people',
  geo: 'library',
  aiStatus: 'people',
  backupUnlock: 'phone',
  httpApi: 'shell',
};

/** Bus / inline bypass subscriber → owning module or layer. */
export const ORCHESTRATION_SUBSCRIBER_OWNER: Record<string, ModuleOwnerId> = {
  photoCatalogSync: 'library',
  locationCounts: 'library',
  libraryGridBootstrapOnScan: 'library',
  selectionPreviewSync: 'library',
  previewDetailsUi: 'library',
  metadataSavedRefresh: 'library',
  editorSavedRefresh: 'editor',
  catalogSyncOnTaskComplete: 'library',
  reviewPanelLiveDelta: 'people',
  reviewPanelClusterProgress: 'people',
  reviewPanelQueueReady: 'people',
  reviewStats: 'people',
  peopleList: 'people',
  personDetailPhotos: 'people',
  faceOverlayReload: 'people',
  personDetailSelectionSync: 'people',
  reviewAutoAssignProgress: 'people',
  aiDataSync: 'people',
  aiAnalysisSpinner: 'people',
  settingsRefetch: 'settings',
  aiDownloadProgress: 'settings',
  libraryGridDelta: 'kernel',
  gridBootstrap: 'kernel',
  gridWindowFetch: 'kernel',
  gridEviction: 'kernel',
};

export function moduleOwnerLabel(owner: ModuleOwnerId): string {
  return MODULE_OWNER_LABELS[owner];
}

export function orchestrationSubscriberOwner(subscriberId: string): ModuleOwnerId {
  return ORCHESTRATION_SUBSCRIBER_OWNER[subscriberId] ?? 'orchestration';
}
