import type { IpcMain } from 'electron';
import type { MediaManagerApi } from './api.types';
import type { ApiRouteDefinition, ApiRouteName, IPC_EVENT_CHANNELS } from './routes';
import {
  API_ROUTE_MANIFEST,
  getManifestClientRoutes,
  getManifestIpcRoutes,
} from './routes';

type IpcInvoke = (channel: string, ...args: unknown[]) => Promise<unknown>;

type HttpRequest = <T>(path: string, init?: RequestInit) => Promise<T>;

type EventChannel = (typeof IPC_EVENT_CHANNELS)[number];

type SubscribeEvent = <T>(channel: EventChannel, callback: (payload: T) => void) => () => void;

/** The event-listener subset of the client API, shared by every transport. */
export type ApiEventMethods = Pick<
  MediaManagerApi,
  | 'onScanProgress'
  | 'onDupeProgress'
  | 'onOrganizeProgress'
  | 'onAiProgress'
  | 'onRepairProgress'
  | 'onStraightenProgress'
  | 'onMetadataEmbedProgress'
  | 'onPhoneBackupExportProgress'
  | 'onPhotosChanged'
  | 'onSettingsChanged'
  | 'onReviewQueueReady'
  | 'onReviewDelta'
  | 'onClusterProgress'
  | 'onAutoAssignProgress'
>;

/**
 * Builds the API's `on*` event subscriptions from a transport-specific `subscribeEvent`.
 * Keeps the method→channel mapping in one place so IPC (preload) and SSE (HTTP) clients
 * cannot drift apart.
 */
export function createEventApiMethods(subscribeEvent: SubscribeEvent): ApiEventMethods {
  return {
    onScanProgress: (cb) => subscribeEvent('scan:progress', cb),
    onDupeProgress: (cb) => subscribeEvent('dupes:progress', cb),
    onOrganizeProgress: (cb) => subscribeEvent('organize:progress', cb),
    onAiProgress: (cb) => subscribeEvent('ai:progress', cb),
    onRepairProgress: (cb) => subscribeEvent('repair:progress', cb),
    onStraightenProgress: (cb) => subscribeEvent('straighten:progress', cb),
    onMetadataEmbedProgress: (cb) => subscribeEvent('metadata-embed:progress', cb),
    onPhoneBackupExportProgress: (cb) => subscribeEvent('phone-backup-export:progress', cb),
    onPhotosChanged: (cb) => subscribeEvent('photos:changed', () => cb()),
    onSettingsChanged: (cb) => subscribeEvent('settings:changed', () => cb()),
    onReviewQueueReady: (cb) => subscribeEvent('ai:reviewQueueReady', cb),
    onReviewDelta: (cb) => subscribeEvent('ai:reviewDelta', cb),
    onClusterProgress: (cb) => subscribeEvent('ai:clusterProgress', cb),
    onAutoAssignProgress: (cb) => subscribeEvent('ai:autoAssignProgress', cb),
  };
}

/** Substitute `:param` placeholders in an HTTP path using positional argument values. */
export function buildHttpPath(template: string, args: unknown[]): string {
  let argIndex = 0;
  return template.replace(/:([a-zA-Z]+)/g, () => {
    const value = args[argIndex++];
    return encodeURIComponent(String(value ?? ''));
  });
}

/** Append query string pairs from trailing optional object arguments (e.g. search filters). */
export function appendQueryFromArgs(httpPath: string, args: unknown[], routeName: ApiRouteName): string {
  if (routeName === 'removeLocation') {
    const options = args[1] as { purgeArtifacts?: boolean } | undefined;
    if (options?.purgeArtifacts) {
      return `${httpPath}?purgeArtifacts=1`;
    }
    return httpPath;
  }

  if (routeName === 'syncPhotos' || routeName === 'syncAiData') {
    const since = args[0];
    return `${httpPath}?since=${encodeURIComponent(String(since ?? 0))}`;
  }

  if (routeName === 'getFaceReviewQueue') {
    const preview = args[0] as
      | { clusterThreshold?: number; matchMinScore?: number; matchMinMargin?: number }
      | undefined;
    if (!preview) return httpPath;
    const params = new URLSearchParams();
    if (preview.clusterThreshold !== undefined) {
      params.set('clusterThreshold', String(preview.clusterThreshold));
    }
    if (preview.matchMinScore !== undefined) {
      params.set('matchMinScore', String(preview.matchMinScore));
    }
    if (preview.matchMinMargin !== undefined) {
      params.set('matchMinMargin', String(preview.matchMinMargin));
    }
    const qs = params.toString();
    return qs ? `${httpPath}?${qs}` : httpPath;
  }

  if (routeName === 'previewAutoAssignPass') {
    const options = args[0] as { minScore?: number; minMargin?: number } | undefined;
    if (!options) return httpPath;
    const params = new URLSearchParams();
    if (options.minScore !== undefined) {
      params.set('minScore', String(options.minScore));
    }
    if (options.minMargin !== undefined) {
      params.set('minMargin', String(options.minMargin));
    }
    const qs = params.toString();
    return qs ? `${httpPath}?${qs}` : httpPath;
  }

  if (routeName === 'listGeoPlaces') {
    const options = args[0] as { kind?: string; limit?: number } | undefined;
    const params = new URLSearchParams();
    if (options?.kind) params.set('kind', options.kind);
    if (options?.limit !== undefined) params.set('limit', String(options.limit));
    const qs = params.toString();
    return qs ? `${httpPath}?${qs}` : httpPath;
  }

  if (routeName === 'searchGeoPlaces') {
    const params = new URLSearchParams();
    if (typeof args[0] === 'string') params.set('q', args[0]);
    if (typeof args[1] === 'number') params.set('limit', String(args[1]));
    const qs = params.toString();
    return qs ? `${httpPath}?${qs}` : httpPath;
  }

  if (routeName === 'getPhoneAppChats') {
    const search = args[2];
    if (typeof search === 'string' && search.length > 0) {
      return `${httpPath}?search=${encodeURIComponent(search)}`;
    }
    return httpPath;
  }

  const lastArg = args[args.length - 1];
  if (typeof lastArg !== 'object' || lastArg === null || Array.isArray(lastArg)) {
    if (routeName === 'getPhoneChats' || routeName === 'getPhoneContacts' || routeName === 'getPhoneNotes' || routeName === 'getPhoneMail' || routeName === 'getPhoneBrowserHistory' || routeName === 'getPhoneCalls' || routeName === 'getPhoneVoicemail') {
      const search = args[1];
      if (typeof search === 'string' && search.length > 0) {
        return `${httpPath}?search=${encodeURIComponent(search)}`;
      }
    }
    return httpPath;
  }

  if (routeName === 'getPhoneCalendarEvents') {
    const query = lastArg as { startMs?: number; endMs?: number };
    const params = new URLSearchParams();
    if (query.startMs !== undefined) params.set('startMs', String(query.startMs));
    if (query.endMs !== undefined) params.set('endMs', String(query.endMs));
    const qs = params.toString();
    return qs ? `${httpPath}?${qs}` : httpPath;
  }

  return httpPath;
}

function bodyArgIndex(route: ApiRouteDefinition): number {
  const pathParamCount = (route.httpPath?.match(/:[a-zA-Z]+/g) ?? []).length;
  if (route.httpMethod === 'GET' || route.httpMethod === 'DELETE') return -1;
  return pathParamCount;
}

function buildRequestBody(route: ApiRouteDefinition, args: unknown[]): string | undefined {
  const bodyIndex = bodyArgIndex(route);
  if (bodyIndex < 0) {
    if (route.httpMethod === 'POST' || route.httpMethod === 'PATCH') return '{}';
    return undefined;
  }

  const payload = args[bodyIndex];
  if (route.name === 'findSimilar') {
    return JSON.stringify({ photoId: args[0], options: args[1] });
  }
  if (route.name === 'queryPhotoIndices') {
    return JSON.stringify({ options: args[0], photoIds: args[1] });
  }
  if (route.name === 'createPerson') {
    return JSON.stringify({ name: args[0], representativeFaceId: args[1] });
  }
  if (route.name === 'mergePeople') {
    return JSON.stringify({ sourceId: args[0], targetId: args[1] });
  }
  if (route.name === 'createManualFace') {
    return JSON.stringify({ photoId: args[0], box: args[1] });
  }
  if (route.name === 'rotatePhoto') {
    return JSON.stringify({ direction: args[1] });
  }
  if (route.name === 'updateFaceBox') {
    return JSON.stringify({ box: args[1] });
  }
  if (route.name === 'unlockLocation') {
    return JSON.stringify({ password: args[1], rememberPassword: args[2] });
  }
  if (route.name === 'renameLocation') {
    return JSON.stringify({ label: args[1] });
  }
  if (route.name === 'trashPhotos') {
    const options = args[1] as { cleanupEmptyDirs?: boolean } | undefined;
    return JSON.stringify({ ids: args[0], cleanupEmptyDirs: options?.cleanupEmptyDirs });
  }
  if (route.name === 'planMoveToFolder') {
    return JSON.stringify({ photoIds: args[0], destDir: args[1] });
  }
  if (route.name === 'downloadBackupPhotos') {
    return JSON.stringify({ photoIds: args[0], destDir: args[1] });
  }
  if (route.name === 'createFolder') {
    return JSON.stringify({ parentDir: args[0], name: args[1] });
  }
  if (route.name === 'pickFolder') {
    return JSON.stringify({ defaultPath: args[0] });
  }
  if (route.name === 'setTheme') {
    return JSON.stringify({ theme: args[0] });
  }
  if (route.name === 'downloadEmbeddedChatModel') {
    return JSON.stringify({ isMobile: Boolean(args[0]) });
  }
  if (typeof payload === 'object' && payload !== null) {
    return JSON.stringify(payload);
  }
  return JSON.stringify(payload ?? {});
}

/** Register ipcMain.handle for manifest routes that have a direct handler. */
export function registerIpcRoutes(
  ipcMain: IpcMain,
  handlers: Record<string, (...args: unknown[]) => unknown>,
  routes: readonly ApiRouteDefinition[] = getManifestIpcRoutes(),
): void {
  const registered = new Set<string>();
  for (const route of routes) {
    if (registered.has(route.ipcChannel)) continue;
    const handler = handlers[route.ipcChannel];
    if (!handler) continue;
    ipcMain.handle(route.ipcChannel, (_event, ...args: unknown[]) => handler(...args));
    registered.add(route.ipcChannel);
  }
}

/** Build preload invoke wrappers for manifest IPC routes. */
export function createIpcApiMethods(
  invoke: IpcInvoke,
  routes: readonly ApiRouteDefinition[] = getManifestIpcRoutes(),
): Partial<Record<ApiRouteName, (...args: unknown[]) => Promise<unknown>>> {
  const methods: Partial<Record<ApiRouteName, (...args: unknown[]) => Promise<unknown>>> = {};
  for (const route of routes) {
    methods[route.name] = (...args: unknown[]) => invoke(route.ipcChannel, ...args);
  }
  return methods;
}

/** Build HTTP fetch wrappers for manifest routes with standard request/response shapes. */
export function createHttpApiMethods(
  request: HttpRequest,
  routes: readonly ApiRouteDefinition[] = getManifestClientRoutes(),
): Partial<Record<ApiRouteName, (...args: unknown[]) => Promise<unknown>>> {
  const methods: Partial<Record<ApiRouteName, (...args: unknown[]) => Promise<unknown>>> = {};

  for (const route of routes) {
    if (!route.httpPath || !route.httpMethod) continue;

    methods[route.name] = (...args: unknown[]) => {
      const pathWithParams = buildHttpPath(route.httpPath!, args);
      const path = appendQueryFromArgs(pathWithParams, args, route.name);
      const body = buildRequestBody(route, args);
      const init: RequestInit = { method: route.httpMethod };
      if (body !== undefined) init.body = body;
      return request(path, init);
    };
  }

  return methods;
}

export function listRegisteredIpcChannels(
  routes: readonly ApiRouteDefinition[] = API_ROUTE_MANIFEST,
): string[] {
  return routes.map((route) => route.ipcChannel);
}
