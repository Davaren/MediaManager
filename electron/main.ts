import {
  BrowserWindow,
  app,
  dialog,
  ipcMain,
  protocol,
  safeStorage,
  shell,
} from 'electron';
import * as fs from 'fs';
import * as path from 'path';
import type {
  AcceptTagsPayload,
  AiSettings,
  AnalyzeOptions,
  DupeScanOptions,
  EditorSavePayload,
  ExportOptions,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  FaceBox,
  PersonUpdatePatch,
  FindSimilarOptions,
  ImageRepairOptions,
  ImageStraightenOptions,
  CleanupEmptyDirsOptions,
  OrganizeOptions,
  OrganizePlan,
  PhotoMetadataUpdate,
  MetadataEmbedScope,
  PhotosQueryOptions,
  PhoneCalendarQuery,
  PhoneMessagesQuery,
  Settings,
  ThemePreference,
  TrashOptions,
  ClearCacheRequest,
} from '../src/shared/types';
import { IPC_EVENT_CHANNELS } from '../src/shared/routes';
import { registerIpcRoutes } from '../src/shared/routeBinding';
import { MediaManagerContext } from '../server/core/context';
import { SettingsStore } from '../server/core/store';
import { sanitizeSettingsForClient } from '../server/settingsSanitize';
import { serveMediaFetchResponse } from '../server/core/mediaServe';
import { configurePaths } from '../server/core/paths';
import { initReadonlySqliteBackend } from '../server/core/sqlite/readonlyDb';
import { initWritableSqliteBackend } from '../server/core/sqlite/writableDb';
import { initLibraryStore } from '../server/core/library/init';
import { createDefaultSecretCrypto } from '../server/core/secretCrypto';
import { listenHttpApi } from '../server/index';
import {
  bypassStartupHttpApi,
} from '../src/shared/startupBypass';
import { bootMark, bootSummary, bootTimed, bootTimedSync } from '../src/shared/bootLog';
import {
  downloadGeneratedImageBuffer,
  suggestGeneratedMediaFilename,
  writeGeneratedImageFile,
} from '../server/core/ai/saveGeneratedImage';
import type { SaveAssistantGeneratedImageResult } from '../src/shared/types';

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'thumb',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'media',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'motion',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'edit-base',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'face',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'person-avatar',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'contact-avatar',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'voicemail-audio',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'app-file',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      stream: true,
      corsEnabled: true,
      bypassCSP: true,
    },
  },
]);

let mainWindow: BrowserWindow | null = null;
let ctx: MediaManagerContext | undefined;
let shellSettings: SettingsStore | undefined;
let shellBootstrapDone = false;
let catalogReady = false;
let rendererLoaded = false;

function trySignalShellReady(): void {
  if (!shellBootstrapDone || !rendererLoaded) {
    bootMark('main:waiting-for-shell', {
      shellBootstrapDone,
      rendererLoaded,
    });
    return;
  }
  bootMark('main:shell-ready');
  send('startup:shell-ready', {});
}

function signalCatalogReady(): void {
  if (!catalogReady || !rendererLoaded) {
    bootMark('main:waiting-for-catalog', {
      catalogReady,
      rendererLoaded,
    });
    return;
  }
  bootMark('main:startup-ready');
  bootSummary('main-to-ready');
  send('startup:ready', {});
}

function send(channel: string, payload: unknown): void {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send(channel, payload);
  }
}

function createSecretCrypto() {
  if (safeStorage.isEncryptionAvailable()) {
    return {
      encrypt: (plain: string) => safeStorage.encryptString(plain).toString('base64'),
      decrypt: (encoded: string) => safeStorage.decryptString(Buffer.from(encoded, 'base64')),
    };
  }
  return createDefaultSecretCrypto();
}

function createWindow(): void {
  const isDev = Boolean(process.env.VITE_DEV_SERVER_URL);
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 880,
    minHeight: 560,
    backgroundColor: '#101216',
    show: isDev,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
    },
  });

  if (!isDev) {
    mainWindow.once('ready-to-show', () => mainWindow?.show());
  }
  mainWindow.setMenuBarVisibility(false);

  mainWindow.webContents.on('console-message', (_event, level, message, line, sourceId) => {
    const tag = level === 3 ? 'error' : level === 2 ? 'warn' : 'log';
    console[tag === 'log' ? 'log' : tag](`[renderer] ${message} (${sourceId}:${line})`);
  });
  mainWindow.webContents.on('preload-error', (_event, preloadPath, error) => {
    console.error('[renderer] preload-error', preloadPath, error);
  });
  mainWindow.webContents.on('did-fail-load', (_event, code, description, url) => {
    console.error('[renderer] did-fail-load', code, description, url);
  });
  mainWindow.webContents.on('render-process-gone', (_event, details) => {
    console.error('[renderer] render-process-gone', details.reason, details.exitCode);
  });
  mainWindow.webContents.on('did-finish-load', () => {
    rendererLoaded = true;
    bootMark('main:renderer-did-finish-load', { shellBootstrapDone, catalogReady });
    trySignalShellReady();
    signalCatalogReady();
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl).catch((err) => {
      console.error('[renderer] loadURL failed', err);
    });
    mainWindow.show();
    mainWindow.focus();
  } else {
    mainWindow.loadFile(path.join(__dirname, '../dist/index.html'));
  }
}

function extractId(requestUrl: string): string {
  const url = new URL(requestUrl);
  const fromPath = url.pathname.replace(/^\/+/, '');
  const raw = fromPath || url.hostname;
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function extractContactAvatarRef(requestUrl: string): { locationId: string; contactId: string } | null {
  const url = new URL(requestUrl);
  const locationId = decodeURIComponent(url.hostname);
  const contactId = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!locationId || !contactId) return null;
  return { locationId, contactId };
}

function extractVoicemailAudioRef(requestUrl: string): { locationId: string; entryId: string } | null {
  const url = new URL(requestUrl);
  const locationId = decodeURIComponent(url.hostname);
  const entryId = decodeURIComponent(url.pathname.replace(/^\/+/, ''));
  if (!locationId || !entryId) return null;
  return { locationId, entryId };
}

function extractAppFileRef(
  requestUrl: string,
): { locationId: string; appId: string; relativePath: string } | null {
  const url = new URL(requestUrl);
  const locationId = decodeURIComponent(url.hostname);
  const appId = decodeURIComponent(url.pathname.replace(/^\/+/, '').split('/')[0] ?? '');
  const relativePath = url.searchParams.get('path');
  if (!locationId || !appId || !relativePath) return null;
  return { locationId, appId, relativePath };
}

function registerProtocols(): void {
  protocol.handle('thumb', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolveThumbnail(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('media', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolveMedia(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('motion', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolveMotion(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('edit-base', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolveEditBase(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('face', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolveFaceCrop(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('person-avatar', async (request) => {
    const id = extractId(request.url);
    const result = await ctx!.resolvePersonAvatar(id);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('contact-avatar', async (request) => {
    const ref = extractContactAvatarRef(request.url);
    if (!ref) return new Response(null, { status: 404 });
    const result = await ctx!.resolveContactAvatar(ref.locationId, ref.contactId);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('voicemail-audio', async (request) => {
    const ref = extractVoicemailAudioRef(request.url);
    if (!ref) return new Response(null, { status: 404 });
    const result = await ctx!.resolveVoicemailAudio(ref.locationId, ref.entryId);
    if (!result) return new Response(null, { status: 404 });
    return serveMediaFetchResponse(request, result.path, result.contentType);
  });

  protocol.handle('app-file', async (request) => {
    const ref = extractAppFileRef(request.url);
    if (!ref) return new Response(null, { status: 404 });
    try {
      const filePath = await ctx!.resolvePhoneAppFile(ref.locationId, ref.appId, ref.relativePath);
      const contentType = (await import('../server/core/mediaServe')).guessMediaContentType(filePath) ?? 'application/octet-stream';
      return serveMediaFetchResponse(request, filePath, contentType);
    } catch {
      return new Response(null, { status: 404 });
    }
  });
}

function wireContextEvents(): void {
  for (const channel of IPC_EVENT_CHANNELS) {
    ctx!.on(channel, (payload) => send(channel, payload));
  }
}

function clientSettings(settings: Settings): Settings {
  return sanitizeSettingsForClient(settings);
}

async function saveAssistantGeneratedImage(body: {
  url: string;
  prompt?: string;
  subjectPersonName?: string;
  kind?: 'image' | 'video';
}): Promise<SaveAssistantGeneratedImageResult> {
  try {
    const kind = body.kind ?? 'image';
    const { buffer, ext } = await downloadGeneratedImageBuffer(body.url, kind);
    const defaultPath = suggestGeneratedMediaFilename(body.prompt, ext, kind, {
      personName: body.subjectPersonName,
    });
    const result = await dialog.showSaveDialog(mainWindow!, {
      title: kind === 'video' ? 'Save generated video' : 'Save generated image',
      defaultPath,
      filters: [
        kind === 'video'
          ? { name: 'Videos', extensions: ['mp4', 'webm', 'mov'] }
          : { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif'] },
      ],
    });
    if (result.canceled || !result.filePath) {
      return { ok: false, canceled: true };
    }
    writeGeneratedImageFile(result.filePath, buffer);
    return { ok: true, path: result.filePath };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

function createIpcHandlerMap(): Record<string, (...args: unknown[]) => unknown> {
  return {
    'settings:get': () => clientSettings(ctx!.getSettings()),
    'settings:setTheme': (theme) => clientSettings(ctx!.setTheme(theme as ThemePreference)),
    'settings:updateAi': (patch) =>
      clientSettings(ctx!.updateAiSettings(patch as Partial<AiSettings>)),
    'settings:updateGeneral': (patch) =>
      clientSettings(
        ctx!.updateGeneralSettings(
          patch as Pick<
            Settings,
            'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'hideNsfw' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
          >,
        ),
      ),
    'cache:stats': () => ctx!.getCacheStats(),
    'cache:clear': (request) => ctx!.clearCache(request as ClearCacheRequest),
    'startup:appLoadInteractive': () => {
      ctx!.notifyAppLoadInteractive();
    },
    'locations:unlock': (id, password, rememberPassword) =>
      ctx!
        .unlockLocation(id as string, password as string, (rememberPassword as boolean) ?? false)
        .then(clientSettings),
    'locations:status': (id) => ctx!.getLocationStatus(id as string),
    'locations:counts': () => ctx!.getLocationCounts(),
    'locations:rename': (id, label) =>
      clientSettings(ctx!.renameLocation(id as string, label as string)),
    'locations:remove': (id, options) =>
      clientSettings(
        ctx!.removeLocation(id as string, options as { purgeArtifacts?: boolean } | undefined),
      ),
    'locations:rescan': (id) => {
      ctx!.rescanLocation(id as string);
    },
    'locations:scanCancel': (id) => {
      ctx!.cancelLocationScan(id as string);
    },
    'phone:capabilities': (locationId) => ctx!.getPhoneCapabilities(locationId as string),
    'phone:chats': (locationId, search) => ctx!.getPhoneChats(locationId as string, search as string | undefined),
    'phone:messages': (locationId, query) =>
      ctx!.getPhoneMessages(locationId as string, query as PhoneMessagesQuery),
    'phone:contacts': (locationId, search) => ctx!.getPhoneContacts(locationId as string, search as string | undefined),
    'phone:contactMedia': (locationId, contactId) =>
      ctx!.getPhoneContactMedia(locationId as string, contactId as string),
    'phone:calendar': (locationId, query) =>
      ctx!.getPhoneCalendarEvents(
        locationId as string,
        (query as PhoneCalendarQuery | undefined) ?? {},
      ),
    'phone:notes': (locationId, search) => ctx!.getPhoneNotes(locationId as string, search as string | undefined),
    'phone:mail': (locationId, search) => ctx!.getPhoneMail(locationId as string, search as string | undefined),
    'phone:browserHistory': (locationId, search) =>
      ctx!.getPhoneBrowserHistory(locationId as string, search as string | undefined),
    'phone:calls': (locationId, search) =>
      ctx!.getPhoneCalls(locationId as string, search as string | undefined),
    'phone:voicemail': (locationId, search) =>
      ctx!.getPhoneVoicemail(locationId as string, search as string | undefined),
    'phone:apps': (locationId) => ctx!.getPhoneApps(locationId as string),
    'phone:appFiles': (locationId, appId, opts) =>
      ctx!.getPhoneAppFiles(
        locationId as string,
        appId as string,
        (opts as { pathPrefix?: string; limit?: number; offset?: number } | undefined)?.pathPrefix,
        opts as { limit?: number; offset?: number } | undefined,
      ),
    'phone:appChats': (locationId, app, search) =>
      ctx!.getPhoneAppChats(
        locationId as string,
        app as import('../src/shared/types').PhoneAppReaderKind,
        search as string | undefined,
      ),
    'phone:appMessages': (locationId, app, query) =>
      ctx!.getPhoneAppMessages(
        locationId as string,
        app as import('../src/shared/types').PhoneAppReaderKind,
        query as import('../src/shared/types').PhoneAppMessagesQuery,
      ),
    'photos:messageLink': (photoId) => ctx!.getPhotoMessageLink(photoId as string),
    'photos:query': (options) => ctx!.queryPhotos(options as PhotosQueryOptions),
    'photos:snapshot': (options) => ctx!.queryPhotosSnapshot(options as PhotosQueryOptions),
    'photos:bootstrap': (options) => ctx!.queryPhotosBootstrap(options as PhotosQueryOptions),
    'photos:indices': (options, photoIds) =>
      ctx!.queryPhotoIndices(options as PhotosQueryOptions, photoIds as string[]),
    'geo:places': (options) =>
      ctx!.listGeoPlaces(options as { kind?: 'country' | 'city'; limit?: number } | undefined),
    'geo:searchPlaces': (query, limit) =>
      ctx!.searchGeoPlaces(query as string, limit as number | undefined),
    'geo:mapPoints': (options) => ctx!.getGeoMapPoints(options as PhotosQueryOptions),
    'geo:geocode': () => ctx!.startGeocodeJob(),
    'geo:geocodeCancel': () => {
      ctx!.cancelGeocodeJob();
    },
    'geo:gpsBackfill': async () => ({ processed: await ctx!.rerunGpsBackfill() }),
    'geo:updateSettings': (patch) =>
      ctx!.updateGeoSettings(patch as import('../src/shared/types').GeoSettings),
    'photos:get': (id) => ctx!.getPhoto(id as string),
    'photos:getMetadata': (id) => ctx!.getPhotoMetadata(id as string),
    'photos:updateMetadata': (id, patch) =>
      ctx!.updatePhotoMetadata(id as string, patch as PhotoMetadataUpdate),
    'photos:embedMetadata': (id) => ctx!.embedPhotoMetadata(id as string),
    'photos:planEmbedMetadata': (scope) => ctx!.planEmbedMetadata(scope as MetadataEmbedScope),
    'photos:embedMetadataBatch': (scope) => ctx!.embedPhotos(scope as MetadataEmbedScope),
    'photos:embedMetadataCancel': () => {
      ctx!.cancelEmbedMetadata();
    },
    'photos:sync': (sinceRevision) => ctx!.syncPhotos(sinceRevision as number),
    'ai:sync': (sinceRevision) => ctx!.syncAiData(sinceRevision as number),
    'photos:findSimilar': (targetPhotoId, options) =>
      ctx!.findSimilar(targetPhotoId as string, options as FindSimilarOptions | undefined),
    'photos:createFolder': (parentDir, name) => ctx!.createFolder(parentDir as string, name as string),
    'photos:planMoveToFolder': (photoIds, destDir) =>
      ctx!.planMoveToFolder(photoIds as string[], destDir as string),
    'organize:plan': (options) => ctx!.planOrganize(options as OrganizeOptions),
    'organize:apply': (plan) => ctx!.applyOrganize(plan as OrganizePlan),
    'organize:cleanupEmptyDirs': (options) =>
      ctx!.cleanupEmptyDirs(options as CleanupEmptyDirsOptions),
    'dupes:scan': (options) => ctx!.scanDupes(options as DupeScanOptions),
    'dupes:cancel': () => {
      ctx!.cancelDupes();
    },
    'dupes:trash': (ids, options) => ctx!.trashPhotos(ids as string[], options as TrashOptions | undefined),
    'images:repair': (options) => ctx!.repairImages((options as ImageRepairOptions | undefined) ?? {}),
    'images:repairCancel': () => {
      ctx!.cancelImageRepair();
    },
    'images:straighten': (options) =>
      ctx!.straightenImages((options as ImageStraightenOptions | undefined) ?? {}),
    'images:straightenCancel': () => {
      ctx!.cancelImageStraighten();
    },
    'photos:straighten': (photoId) => ctx!.straightenPhoto(photoId as string),
    'photos:straightenBackup': (photoId) => ctx!.hasStraightenBackup(photoId as string),
    'photos:straightenRestore': (photoId) => ctx!.restoreStraightenBackup(photoId as string),
    'ai:analyze': (options) => ctx!.startAnalysis(options as AnalyzeOptions | undefined),
    'ai:reembed': () => ctx!.startReembedFaces(),
    'ai:cancel': () => {
      ctx!.cancelAnalysis();
    },
    'ai:getPhotoAnalysis': (id) => ctx!.getPhotoAnalysis(id as string),
    'ai:listPeopleBasic': () => ctx!.listPeopleBasic(),
    'ai:listPeople': () => ctx!.listPeople(),
    'ai:listPersonFaces': (personId) => ctx!.listPersonFaces(personId as string),
    'ai:getPersonDetail': (personId) => ctx!.getPersonDetail(personId as string),
    'ai:clearPlaceholders': () => ctx!.clearAllPlaceholders(),
    'ai:createPerson': (name, representativeFaceId) =>
      ctx!.createPerson(name as string, representativeFaceId as string | undefined),
    'ai:updatePerson': (personId, patch) => ctx!.updatePerson(personId as string, patch as PersonUpdatePatch),
    'ai:deletePerson': (personId) => {
      ctx!.deletePerson(personId as string);
    },
    'ai:mergePeople': (sourceId, targetId) => ctx!.mergePeople(sourceId as string, targetId as string),
    'ai:listCharacterReferenceSheets': (personId) =>
      ctx!.listCharacterReferenceSheets(personId as string),
    'ai:getCharacterReferenceSheet': (personId, eraKey) =>
      ctx!.getCharacterReferenceSheet(personId as string, eraKey as string),
    'ai:buildCharacterReferenceSheet': (personId, request) =>
      ctx!.buildCharacterReferenceSheet(
        personId as string,
        request as import('../src/shared/characterSheet').CharacterSheetBuildRequest,
      ),
    'ai:setCharacterReferenceSheetActive': (personId, eraKey) =>
      ctx!.setCharacterReferenceSheetActive(personId as string, eraKey as string),
    'ai:renameCharacterReferenceSheetLabel': (personId, eraKey, labelOrBody) =>
      ctx!.renameCharacterReferenceSheetLabel(
        personId as string,
        eraKey as string,
        typeof labelOrBody === 'string'
          ? labelOrBody
          : (labelOrBody as { label: string }).label,
      ),
    'ai:assignCharacterReferenceSheetSlot': (personId, eraKey, slotKey, assign) =>
      ctx!.assignCharacterReferenceSheetSlot(
        personId as string,
        eraKey as string,
        slotKey as string,
        assign as import('../src/shared/characterSheet').CharacterSheetSlotAssignRequest,
      ),
    'ai:deleteCharacterReferenceSheet': (personId, eraKey) =>
      ctx!.deleteCharacterReferenceSheet(personId as string, eraKey as string),
    'ai:normalizeCharacterReferenceSheet': (personId, eraKey, request) =>
      ctx!.normalizeCharacterReferenceSheet(
        personId as string,
        eraKey as string,
        request as import('../src/shared/characterSheet').CharacterSheetNormalizeRequest,
      ),
    'ai:getCharacterSheetNormalizeProgress': (_personId, _eraKey, taskId) =>
      ctx!.getCharacterSheetNormalizeProgress(taskId as string),
    'ai:cancelCharacterSheetNormalize': (_personId, _eraKey, taskId) =>
      ctx!.cancelCharacterSheetNormalize(taskId as string),
    'ai:regenerateCharacterReferenceSheetSlot': (personId, eraKey, slotKey, body) =>
      ctx!.regenerateCharacterReferenceSheetSlot(
        personId as string,
        eraKey as string,
        slotKey as string,
        (body as { normalization?: import('../src/shared/characterSheet').CharacterSheetNormalizationOptions })
          .normalization,
      ),
    'ai:assignFace': (faceId, patch) => ctx!.assignFace(faceId as string, patch as FaceAssignPatch),
    'ai:assignFacesBatch': (payload) => ctx!.assignFacesBatch(payload as FaceAssignBatchPayload),
    'ai:excludeFacesFromReview': (payload) =>
      ctx!.excludeFacesFromReviewCluster(payload as import('../src/shared/types').ExcludeFacesFromReviewPayload),
    'ai:skipFacesFromReview': (payload) =>
      ctx!.skipFacesFromReview(payload as import('../src/shared/types').SkipFacesFromReviewPayload),
    'ai:deleteFacesBatch': (payload) =>
      ctx!.deleteFacesBatch(payload as import('../src/shared/types').DeleteFacesBatchPayload),
    'ai:includeFacesInReview': (payload) =>
      ctx!.includeFacesInReview(payload as import('../src/shared/types').IncludeFacesInReviewPayload),
    'ai:getFaceMatchSuggestions': (faceId) => ctx!.getFaceMatchSuggestions(faceId as string),
    'ai:createManualFace': (photoId, box) => ctx!.createManualFace(photoId as string, box as FaceBox),
    'ai:deleteFace': (faceId) =>
      ctx!.deleteFace(faceId as string),
    'ai:updateFaceBox': (faceId, box) => ctx!.updateFaceBox(faceId as string, box as FaceBox),
    'ai:reviewClusters': (preview) =>
      ctx!.getFaceReviewQueue(
        preview as import('../src/shared/types').ReviewPreviewOptions | undefined,
      ),
    'ai:reviewRefresh': () => ctx!.refreshFaceReviewQueue(),
    'ai:reviewAutoAssignPreview': (options) =>
      ctx!.previewAutoAssignPass(
        options as import('../src/shared/types').AutoAssignPassOptions | undefined,
      ),
    'ai:reviewAutoAssign': (options) =>
      ctx!.runAutoAssignPass(
        options as import('../src/shared/types').AutoAssignPassOptions | undefined,
      ),
    'ai:reviewQueueStats': () => ctx!.getReviewQueueStats(),
    'ai:acceptTags': (payload) => ctx!.acceptSuggestedTags(payload as AcceptTagsPayload),
    'ai:acceptTagsBatch': (payload) =>
      ctx!.acceptSuggestedTagsBatch(payload as import('../src/shared/types').AcceptTagsBatchPayload),
    'ai:dismissTagsBatch': (payload) =>
      ctx!.dismissSuggestedTagsBatch(payload as import('../src/shared/types').DismissTagsBatchPayload),
    'ai:clearNsfwFlag': (payload) =>
      ctx!.clearNsfwFlag(payload as import('../src/shared/types').ClearNsfwFlagPayload),
    'ai:captionProviderStatus': () => ctx!.getCaptionProviderStatus(),
    'ai:agentProviderStatus': (options?: import('../src/shared/types').AiStatusProbeOptions) =>
      ctx!.getAgentProviderStatus(options),
    'ai:capabilityStatus': (options?: import('../src/shared/types').AiStatusProbeOptions) =>
      ctx!.getAiCapabilityStatus(options),
    'ai:ollamaModels': (baseUrl) => ctx!.getOllamaModels(baseUrl as string | undefined),
    'ai:assistantChat': (request) => ctx!.runAssistantChat(request as import('../src/shared/types').AssistantChatRequest),
    'ai:assistantConfirm': (request) => ctx!.confirmAssistantAction(request as import('../src/shared/types').AssistantConfirmRequest),
    'ai:assistantTts': (payload) =>
      ctx!.synthesizeAssistantTts((payload as { text: string }).text),
    'ai:assistantVoiceSession': (payload) =>
      ctx!.createAssistantVoiceSession(
        (payload as import('../src/shared/types').AssistantVoiceSessionRequest) ?? {},
      ),
    'ai:assistantVoiceTool': (payload) =>
      ctx!.runAssistantVoiceTool(payload as import('../src/shared/types').AssistantVoiceToolRequest),
    'ai:assistantSaveImage': (payload) =>
      saveAssistantGeneratedImage(payload as {
        url: string;
        prompt?: string;
        subjectPersonName?: string;
        kind?: 'image' | 'video';
      }),
    'ai:startGeneration': (payload) =>
      ctx!.startGeneration(payload as import('../src/shared/types').StartGenerationRequest),
    'ai:getGenerationStatus': (jobId) => ctx!.getGenerationStatus(jobId as string),
    'ai:hardwareProfile': () => ctx!.getHardwareProfile(),
    'ai:modelInstallStatus': () => ctx!.getModelInstallStatus(),
    'ai:cloudFaceStatus': () => ctx!.getCloudFaceStatus(),
    'ai:downloadEnhancedModels': () => ctx!.downloadEnhancedModels(),
    'ai:downloadNsfwModel': () => ctx!.downloadNsfwModel(),
    'ai:downloadEmbeddedChatModel': (...args: unknown[]) =>
      ctx!.downloadEmbeddedChatModel(Boolean(args[0])),
    'edits:has': (photoId) => ctx!.hasEdits(photoId as string),
    'edits:get': (photoId) => ctx!.getEditProject(photoId as string),
    'edits:save': (payload) => ctx!.saveEditProject(payload as EditorSavePayload),
    'edits:revert': (photoId) => ctx!.revertEdits(photoId as string),
    'photos:rotate': (photoId, direction) =>
      ctx!.rotatePhoto(photoId as string, direction as import('../src/shared/types').RotateDirection),
    'edits:loadBase': (photoId) => ctx!.getEditBaseUrl(photoId as string),
    'edits:readBaseImage': (photoId) => ctx!.readEditBaseImage(photoId as string),
    'media:readImage': (photoId) => ctx!.readMediaImage(photoId as string),
    'edits:export': (options) => ctx!.exportEditedImage(options as ExportOptions),
  };
}

function registerIpc(): void {
  // bootstrapShellEarly registers these before ctx exists; swap to ctx-backed handlers.
  ipcMain.removeHandler('settings:get');
  registerIpcRoutes(ipcMain, createIpcHandlerMap());

  ipcMain.handle('locations:add', async (_e, folderPath?: string) => {
    if (folderPath) return clientSettings(await ctx!.addLocation(folderPath));
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Add managed location',
      properties: ['openDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return clientSettings(ctx!.getSettings());
    return clientSettings(await ctx!.addLocation(result.filePaths[0]));
  });

  ipcMain.handle('locations:addBackupPath', (_e, backupPath: string) =>
    clientSettings(ctx!.addBackupLocation(backupPath)),
  );

  ipcMain.handle('locations:addBackup', async () => {
    const folder = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select iPhone/iTunes backup folder',
      properties: ['openDirectory'],
    });
    if (!folder.canceled && folder.filePaths.length > 0) {
      return clientSettings(ctx!.addBackupLocation(folder.filePaths[0]));
    }
    const file = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Android backup (.ab)',
      properties: ['openFile'],
      filters: [{ name: 'Android backup', extensions: ['ab'] }],
    });
    if (file.canceled || file.filePaths.length === 0) return clientSettings(ctx!.getSettings());
    return clientSettings(ctx!.addBackupLocation(file.filePaths[0]));
  });

  ipcMain.handle('phone:exportBackups', async (_e, options: import('../src/shared/types').PhoneBackupExportOptions) => {
    return ctx!.exportPhoneBackups(options);
  });

  ipcMain.handle('phone:exportBackupsCancel', () => {
    ctx!.cancelPhoneBackupExport();
  });

  ipcMain.handle('people:export', async (_e, personId: string, destDir?: string) => {
    let folder = destDir;
    if (!folder) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'Choose export destination folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return { rootDir: '', personName: '', photos: { saved: 0, failed: 0 }, errors: [] };
      }
      folder = picked.filePaths[0];
    }
    return ctx!.exportPerson(personId, folder);
  });

  ipcMain.handle(
    'ai:exportCharacterReferenceSheet',
    async (_e, personId: string, eraKey: string, destDir?: string) => {
      let folder = destDir;
      if (!folder) {
        const picked = await dialog.showOpenDialog(mainWindow!, {
          title: 'Choose export destination folder',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return { path: '' };
        }
        folder = picked.filePaths[0];
      }
      const destPath = path.join(folder, `character-sheet-${eraKey}.jpg`);
      return ctx!.exportCharacterReferenceSheet(personId, eraKey, destPath);
    },
  );

  ipcMain.handle('photos:export', async (_e, photoIds: string[], destDir?: string, title?: string) => {
    let folder = destDir;
    if (!folder) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'Choose export destination folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) {
        return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
      }
      folder = picked.filePaths[0];
    }
    if (!photoIds?.length) {
      return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
    }
    return ctx!.exportPhotos(photoIds, folder, title);
  });

  ipcMain.handle(
    'photos:exportQuery',
    async (_e, query: PhotosQueryOptions, destDir?: string, title?: string) => {
      let folder = destDir;
      if (!folder) {
        const picked = await dialog.showOpenDialog(mainWindow!, {
          title: 'Choose export destination folder',
          properties: ['openDirectory', 'createDirectory'],
        });
        if (picked.canceled || picked.filePaths.length === 0) {
          return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
        }
        folder = picked.filePaths[0];
      }
      try {
        return await ctx!.exportPhotosFromQuery(query, folder, title);
      } catch {
        return { rootDir: '', collectionTitle: '', photos: { saved: 0, failed: 0 }, errors: [] };
      }
    },
  );

  ipcMain.handle('locations:pickBackup', async () => {
    const folder = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select iPhone/iTunes backup folder',
      properties: ['openDirectory'],
    });
    if (!folder.canceled && folder.filePaths.length > 0) return folder.filePaths[0];
    const file = await dialog.showOpenDialog(mainWindow!, {
      title: 'Select Android backup (.ab)',
      properties: ['openFile'],
      filters: [{ name: 'Android backup', extensions: ['ab'] }],
    });
    if (file.canceled || file.filePaths.length === 0) return null;
    return file.filePaths[0];
  });

  ipcMain.handle('photos:reveal', (_e, id: string) => {
    const photo = ctx!.getPhoto(id);
    if (photo) shell.showItemInFolder(photo.path);
  });

  ipcMain.handle('photos:openExternal', (_e, id: string) => {
    const photo = ctx!.getPhoto(id);
    if (photo) void shell.openPath(photo.path);
  });

  ipcMain.handle('photos:downloadBackup', async (_e, photoIds: string[], destDir?: string) => {
    if (photoIds.length === 0) return { saved: [], failed: [] };

    if (photoIds.length === 1 && !destDir) {
      const photo = ctx!.getPhoto(photoIds[0]);
      const result = await dialog.showSaveDialog(mainWindow!, {
        title: 'Save photo',
        defaultPath: photo?.name ?? 'photo.jpg',
      });
      if (result.canceled || !result.filePath) return { saved: [], failed: [] };
      return ctx!.downloadBackupPhotoToPath(photoIds[0], result.filePath);
    }

    let folder = destDir;
    if (!folder) {
      const picked = await dialog.showOpenDialog(mainWindow!, {
        title: 'Choose download folder',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || picked.filePaths.length === 0) return { saved: [], failed: [] };
      folder = picked.filePaths[0];
    }
    return ctx!.downloadBackupPhotos(photoIds, folder);
  });

  ipcMain.handle('photos:pickExportFolder', async () => {
    const picked = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose export destination folder',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (picked.canceled || picked.filePaths.length === 0) return null;
    return picked.filePaths[0];
  });

  ipcMain.handle('photos:pickFolder', async (_e, defaultPath?: string) => {
    const result = await dialog.showOpenDialog(mainWindow!, {
      title: 'Choose destination folder',
      defaultPath: defaultPath || undefined,
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || result.filePaths.length === 0) return null;
    const picked = result.filePaths[0];
    ctx!.validateManagedFolder(picked);
    return picked;
  });
}

async function bootstrapCatalog(): Promise<void> {
  console.log('[PhotoManager] Initializing SQLite backends…');
  await bootTimed('main:sqlite-readonly', () => initReadonlySqliteBackend());
  await bootTimed('main:sqlite-writable', () => initWritableSqliteBackend());

  console.log('[PhotoManager] Opening library store…');
  bootTimedSync('main:library-store', () => initLibraryStore());

  console.log('[PhotoManager] Starting MediaManagerContext…');
  if (!shellSettings) {
    throw new Error('Shell settings store was not initialized');
  }
  ctx = bootTimedSync(
    'main:context',
    () =>
      new MediaManagerContext({
        trashItem: (filePath) => shell.trashItem(filePath),
        secretCrypto: createSecretCrypto(),
        settings: shellSettings,
      }),
  );
  bootTimedSync('main:wire-events', () => wireContextEvents());
  bootTimedSync('main:register-protocols', () => registerProtocols());
  bootTimedSync('main:register-ipc', () => registerIpc());

  catalogReady = true;
  bootMark('main:catalog-ready');
  signalCatalogReady();
  console.log(
    `[PhotoManager] Indexed ${ctx!.getIndexedCount().toLocaleString()} photos (revision ${ctx!.getRevision()})`,
  );
}

/** Load settings.json and expose settings IPC before library.db opens. */
function bootstrapShellEarly(): void {
  console.log('[PhotoManager] Loading settings for shell…');
  shellSettings = bootTimedSync('main:shell-settings', () => new SettingsStore());
  ipcMain.handle('settings:get', () => clientSettings(shellSettings!.get()));
  shellBootstrapDone = true;
  bootMark('main:shell-bootstrap-done');
  trySignalShellReady();
}

function runDeferredStartupTasks(): void {
  setImmediate(() => {
    try {
      if (process.env.VITE_DEV_SERVER_URL && !bypassStartupHttpApi()) {
        console.log('[PhotoManager] Starting HTTP API for browser dev…');
        bootMark('main:http-api-start');
        void listenHttpApi(ctx!, { serveStatic: false })
          .then(() => bootMark('main:http-api-done'))
          .catch((err) => {
            const code = (err as NodeJS.ErrnoException).code;
            if (code === 'EADDRINUSE') {
              console.log(
                `[PhotoManager] HTTP API port ${process.env.MEDIA_MANAGER_PORT ?? 8787} already in use — browser dev will use the existing server`,
              );
              bootMark('main:http-api-done', { alreadyInUse: true });
            } else {
              console.error('[PhotoManager] Failed to start HTTP API for browser dev:', err);
              bootMark('main:http-api-failed');
            }
          });
      } else {
        bootMark('main:http-api-skipped');
      }
    } catch (err) {
      console.error('[PhotoManager] Deferred startup failed:', err);
    }
  });
}

app.whenReady().then(async () => {
  bootMark('main:electron-ready');
  console.log('[PhotoManager] Electron main ready');
  bootTimedSync('main:configure-paths', () =>
    configurePaths({
      userDataDir: app.getPath('userData'),
      tempDir: app.getPath('temp'),
    }),
  );

  bootTimedSync('main:shell-bootstrap', () => bootstrapShellEarly());

  console.log('[PhotoManager] Opening window…');
  bootMark('main:create-window');
  createWindow();

  try {
    await bootstrapCatalog();
    runDeferredStartupTasks();
  } catch (err) {
    console.error('[PhotoManager] Startup failed:', err);
    dialog.showErrorBox(
      'Media Manager startup failed',
      err instanceof Error ? err.message : String(err),
    );
  }

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('window-all-closed', () => {
  ctx?.flush();
  if (process.platform !== 'darwin') app.quit();
});
