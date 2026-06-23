import type { IncomingMessage, ServerResponse } from 'http';
import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  DismissTagsBatchPayload,
  ClearNsfwFlagPayload,
  AiSettings,
  AnalyzeOptions,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  DupeScanOptions,
  EditorSavePayload,
  ExportOptions,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  ExcludeFacesFromReviewPayload,
  SkipFacesFromReviewPayload,
  DeleteFacesBatchPayload,
  IncludeFacesInReviewPayload,
  FaceBox,
  FindSimilarOptions,
  ImageRepairOptions,
  ImageStraightenOptions,
  CleanupEmptyDirsOptions,
  OrganizeOptions,
  OrganizePlan,
  PhotoMetadataUpdate,
  MetadataEmbedScope,
  PhotosQueryOptions,
  Settings,
  ThemePreference,
  ClearCacheRequest,
  AutoAssignPassOptions,
} from '../src/shared/types';
import type { ApiRouteDefinition, HttpOnlyRoute, MediaRoute } from '../src/shared/routes';
import { MediaManagerContext } from './core/context';
import { sanitizeSettingsForClient } from './settingsSanitize';
import * as fs from 'fs';
import * as path from 'path';
import { streamFileToHttpResponse, guessMediaContentType } from './core/mediaServe';
import { pickFolder, pickBackup } from './dialog';

export interface HttpHandlerContext {
  ctx: MediaManagerContext;
  req: IncomingMessage;
  res: ServerResponse;
  url: URL;
  params: Record<string, string>;
  readJsonBody: <T>() => Promise<T>;
  sendJson: (status: number, body: unknown) => void;
}

export type HttpRouteHandler = (context: HttpHandlerContext) => Promise<void> | void;

function parseOptionalFloat(value: string | null): number | undefined {
  if (value === null || value === '') return undefined;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
}

function sendClientSettings(sendJson: (status: number, body: unknown) => void, settings: Settings): void {
  sendJson(200, sanitizeSettingsForClient(settings));
}

export function createManifestHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    getSettings: ({ ctx, sendJson }) => {
      sendClientSettings(sendJson, ctx.getSettings());
    },

    setTheme: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ theme: ThemePreference }>();
      sendClientSettings(sendJson, ctx.setTheme(body.theme));
    },

    updateAiSettings: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<Partial<AiSettings>>();
      sendClientSettings(sendJson, ctx.updateAiSettings(body));
    },

    updateGeneralSettings: async ({ ctx, readJsonBody, sendJson }) => {
      const body =
        await readJsonBody<
          Pick<
            Settings,
            'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
          >
        >();
      sendClientSettings(sendJson, ctx.updateGeneralSettings(body));
    },

    getCacheStats: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.getCacheStats());
    },

    clearCache: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ClearCacheRequest>();
      sendJson(200, await ctx.clearCache(body));
    },

    getMigrationStatus: ({ ctx, sendJson }) => {
      sendJson(200, ctx.getMigrationStatus());
    },

    unlockLocation: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ password: string; rememberPassword?: boolean }>();
      sendClientSettings(
        sendJson,
        await ctx.unlockLocation(params.id, body.password ?? '', body.rememberPassword ?? false),
      );
    },

    getLocationStatus: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getLocationStatus(params.id));
    },

    getLocationCounts: ({ ctx, sendJson }) => {
      sendJson(200, ctx.getLocationCounts());
    },

    renameLocation: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ label?: string }>();
      sendClientSettings(sendJson, ctx.renameLocation(params.id, body.label ?? ''));
    },

    removeLocation: ({ ctx, params, url, sendJson }) => {
      const purgeArtifacts =
        url.searchParams.get('purgeArtifacts') === '1' ||
        url.searchParams.get('purgeArtifacts') === 'true';
      sendClientSettings(sendJson, ctx.removeLocation(params.id, { purgeArtifacts }));
    },

    rescanLocation: ({ ctx, params, sendJson }) => {
      ctx.rescanLocation(params.id);
      sendJson(200, { ok: true });
    },

    cancelLocationScan: ({ ctx, params, sendJson }) => {
      ctx.cancelLocationScan(params.id);
      sendJson(200, { ok: true });
    },

    getPhoneCapabilities: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.getPhoneCapabilities(params.locationId));
    },

    getPhoneChats: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneChats(params.locationId, search));
    },

    getPhoneMessages: async ({ ctx, params, url, sendJson }) => {
      const highlightMessageId = url.searchParams.get('highlightMessageId');
      const beforeId = url.searchParams.get('beforeId');
      const limit = url.searchParams.get('limit');
      sendJson(
        200,
        await ctx.getPhoneMessages(params.locationId, {
          chatId: Number(params.chatId),
          highlightMessageId: highlightMessageId ? Number(highlightMessageId) : undefined,
          beforeId: beforeId ? Number(beforeId) : undefined,
          limit: limit ? Number(limit) : undefined,
        }),
      );
    },

    getPhoneContacts: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneContacts(params.locationId, search));
    },

    getPhoneContactMedia: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.getPhoneContactMedia(params.locationId, params.contactId));
    },

    getPhoneCalendarEvents: async ({ ctx, params, url, sendJson }) => {
      const startMs = url.searchParams.get('startMs');
      const endMs = url.searchParams.get('endMs');
      sendJson(
        200,
        await ctx.getPhoneCalendarEvents(params.locationId, {
          startMs: startMs ? Number(startMs) : undefined,
          endMs: endMs ? Number(endMs) : undefined,
        }),
      );
    },

    getPhoneNotes: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneNotes(params.locationId, search));
    },

    getPhoneMail: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneMail(params.locationId, search));
    },

    getPhoneBrowserHistory: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneBrowserHistory(params.locationId, search));
    },

    getPhoneCalls: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneCalls(params.locationId, search));
    },

    getPhoneVoicemail: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneVoicemail(params.locationId, search));
    },

    getPhoneApps: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.getPhoneApps(params.locationId));
    },

    getPhoneAppFiles: async ({ ctx, params, url, sendJson }) => {
      const pathPrefix = url.searchParams.get('path') ?? '';
      const limit = url.searchParams.get('limit');
      const offset = url.searchParams.get('offset');
      sendJson(
        200,
        await ctx.getPhoneAppFiles(params.locationId, params.appId, pathPrefix, {
          limit: limit ? Number(limit) : undefined,
          offset: offset ? Number(offset) : undefined,
        }),
      );
    },

    getPhoneAppChats: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      const app = params.app as import('../../src/shared/types').PhoneAppReaderKind;
      sendJson(200, await ctx.getPhoneAppChats(params.locationId, app, search));
    },

    getPhoneAppMessages: async ({ ctx, params, url, sendJson }) => {
      const beforeId = url.searchParams.get('beforeId');
      const limit = url.searchParams.get('limit');
      const app = params.app as import('../../src/shared/types').PhoneAppReaderKind;
      sendJson(
        200,
        await ctx.getPhoneAppMessages(params.locationId, app, {
          chatId: params.chatId,
          beforeId: beforeId ?? undefined,
          limit: limit ? Number(limit) : undefined,
        }),
      );
    },

    exportPhoneBackups: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').PhoneBackupExportOptions>();
      sendJson(200, await ctx.exportPhoneBackups(body));
    },

    cancelPhoneBackupExport: async ({ ctx, sendJson }) => {
      ctx.cancelPhoneBackupExport();
      sendJson(200, { ok: true });
    },

    getPhotoMessageLink: ({ ctx, params, sendJson }) => {
      const link = ctx.getPhotoMessageLink(params.photoId);
      if (!link) {
        sendJson(404, { error: 'Not a message photo' });
        return;
      }
      sendJson(200, link);
    },

    queryPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotosQueryOptions>();
      sendJson(200, ctx.queryPhotos(body));
    },

    queryPhotosSnapshot: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotosQueryOptions>();
      sendJson(200, ctx.queryPhotosSnapshot(body));
    },

    queryPhotosBootstrap: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotosQueryOptions>();
      sendJson(200, ctx.queryPhotosBootstrap(body));
    },

    queryPhotoIndices: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ options: PhotosQueryOptions; photoIds: string[] }>();
      sendJson(200, ctx.queryPhotoIndices(body.options, body.photoIds));
    },

    listGeoPlaces: ({ ctx, url, sendJson }) => {
      const kind = url.searchParams.get('kind');
      const limit = parseInt(url.searchParams.get('limit') ?? '200', 10);
      sendJson(200, ctx.listGeoPlaces({
        kind: kind === 'country' || kind === 'city' ? kind : undefined,
        limit: Number.isFinite(limit) ? limit : 200,
      }));
    },

    searchGeoPlaces: ({ ctx, url, sendJson }) => {
      const q = url.searchParams.get('q') ?? '';
      const limit = parseInt(url.searchParams.get('limit') ?? '20', 10);
      sendJson(200, ctx.searchGeoPlaces(q, Number.isFinite(limit) ? limit : 20));
    },

    getGeoMapPoints: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotosQueryOptions>();
      sendJson(200, ctx.getGeoMapPoints(body));
    },

    startGeocodeJob: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.startGeocodeJob());
    },

    cancelGeocodeJob: ({ ctx, sendJson }) => {
      ctx.cancelGeocodeJob();
      sendJson(200, { ok: true });
    },

    rerunGpsBackfill: async ({ ctx, sendJson }) => {
      sendJson(200, { processed: await ctx.rerunGpsBackfill() });
    },

    updateGeoSettings: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<Partial<import('../src/shared/types').GeoSettings>>();
      sendJson(200, ctx.updateGeoSettings(body));
    },

    exportPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoIds: string[]; destDir: string; title?: string }>();
      if (!body.photoIds?.length) {
        sendJson(400, { error: 'No photos to export.' });
        return;
      }
      if (!body.destDir) {
        sendJson(400, { error: 'destDir is required.' });
        return;
      }
      sendJson(200, await ctx.exportPhotos(body.photoIds, body.destDir, body.title));
    },

    exportPhotosFromQuery: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ query: PhotosQueryOptions; destDir: string; title?: string }>();
      if (!body.query) {
        sendJson(400, { error: 'query is required.' });
        return;
      }
      if (!body.destDir) {
        sendJson(400, { error: 'destDir is required.' });
        return;
      }
      try {
        sendJson(200, await ctx.exportPhotosFromQuery(body.query, body.destDir, body.title));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    getPhoto: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhoto(params.id));
    },

    getPhotoMetadata: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhotoMetadata(params.id) ?? {});
    },

    updatePhotoMetadata: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotoMetadataUpdate>();
      try {
        sendJson(200, await ctx.updatePhotoMetadata(params.id, body));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    embedPhotoMetadata: async ({ ctx, params, sendJson }) => {
      try {
        sendJson(200, await ctx.embedPhotoMetadata(params.id));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    planEmbedMetadata: async ({ ctx, readJsonBody, sendJson }) => {
      try {
        const body = await readJsonBody<MetadataEmbedScope>();
        sendJson(200, ctx.planEmbedMetadata(body));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    embedPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      try {
        const body = await readJsonBody<MetadataEmbedScope>();
        sendJson(200, await ctx.embedPhotos(body));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    cancelEmbedMetadata: ({ ctx, sendJson }) => {
      ctx.cancelEmbedMetadata();
      sendJson(200, { ok: true });
    },

    syncPhotos: ({ ctx, url, sendJson }) => {
      const since = Number(url.searchParams.get('since') ?? 0);
      sendJson(200, ctx.syncPhotos(since));
    },

    syncAiData: ({ ctx, url, sendJson }) => {
      const since = Number(url.searchParams.get('since') ?? 0);
      sendJson(200, ctx.syncAiData(since));
    },

    downloadBackupPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoIds: string[]; destDir: string }>();
      sendJson(200, await ctx.downloadBackupPhotos(body.photoIds, body.destDir));
    },

    findSimilar: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoId: string; options?: FindSimilarOptions }>();
      sendJson(200, await ctx.findSimilar(body.photoId, body.options));
    },

    pickFolder: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ defaultPath?: string }>();
      const picked = pickFolder(body.defaultPath);
      if (!picked) {
        sendJson(200, { path: null });
        return;
      }
      try {
        ctx.validateManagedFolder(picked);
      } catch (err) {
        sendJson(400, {
          error: err instanceof Error ? err.message : String(err),
          path: null,
        });
        return;
      }
      sendJson(200, { path: picked });
    },

    createFolder: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ parentDir: string; name: string }>();
      sendJson(200, { path: await ctx.createFolder(body.parentDir, body.name) });
    },

    planMoveToFolder: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoIds: string[]; destDir: string }>();
      sendJson(200, ctx.planMoveToFolder(body.photoIds, body.destDir));
    },

    planOrganize: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<OrganizeOptions>();
      sendJson(200, ctx.planOrganize(body));
    },

    applyOrganize: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<OrganizePlan>();
      sendJson(200, await ctx.applyOrganize(body));
    },

    cleanupEmptyDirs: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<CleanupEmptyDirsOptions>();
      sendJson(200, await ctx.cleanupEmptyDirs(body));
    },

    scanDupes: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<DupeScanOptions>();
      sendJson(200, await ctx.scanDupes(body));
    },

    cancelDupes: ({ ctx, sendJson }) => {
      ctx.cancelDupes();
      sendJson(200, { ok: true });
    },

    trashPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ ids: string[]; cleanupEmptyDirs?: boolean }>();
      sendJson(200, await ctx.trashPhotos(body.ids, { cleanupEmptyDirs: body.cleanupEmptyDirs }));
    },

    repairImages: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ImageRepairOptions>();
      sendJson(200, await ctx.repairImages(body));
    },

    cancelImageRepair: ({ ctx, sendJson }) => {
      ctx.cancelImageRepair();
      sendJson(200, { ok: true });
    },

    straightenImages: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ImageStraightenOptions>();
      sendJson(200, await ctx.straightenImages(body));
    },

    cancelImageStraighten: ({ ctx, sendJson }) => {
      ctx.cancelImageStraighten();
      sendJson(200, { ok: true });
    },

    straightenPhoto: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.straightenPhoto(params.photoId));
    },

    hasStraightenBackup: async ({ ctx, params, sendJson }) => {
      sendJson(200, { hasStraightenBackup: await ctx.hasStraightenBackup(params.photoId) });
    },

    restoreStraightenBackup: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.restoreStraightenBackup(params.photoId));
    },

    startAnalysis: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AnalyzeOptions>();
      sendJson(200, await ctx.startAnalysis(body));
    },

    reembedFaces: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.startReembedFaces());
    },

    cancelAnalysis: ({ ctx, sendJson }) => {
      ctx.cancelAnalysis();
      sendJson(200, { ok: true });
    },

    getPhotoAnalysis: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhotoAnalysis(params.id));
    },

    listPeopleBasic: ({ ctx, sendJson }) => {
      sendJson(200, ctx.listPeopleBasic());
    },

    listPeople: ({ ctx, sendJson }) => {
      sendJson(200, ctx.listPeople());
    },

    listPersonFaces: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.listPersonFaces(params.personId));
    },

    getPersonDetail: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPersonDetail(params.personId));
    },

    exportPerson: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ destDir: string }>();
      sendJson(200, await ctx.exportPerson(params.personId, body.destDir));
    },

    clearAllPlaceholders: ({ ctx, sendJson }) => {
      sendJson(200, ctx.clearAllPlaceholders());
    },

    createPerson: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ name: string; representativeFaceId?: string }>();
      sendJson(200, ctx.createPerson(body.name, body.representativeFaceId));
    },

    updatePerson: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ name?: string; representativeFaceId?: string }>();
      sendJson(200, ctx.updatePerson(params.personId, body));
    },

    deletePerson: ({ ctx, params, sendJson }) => {
      ctx.deletePerson(params.personId);
      sendJson(200, { ok: true });
    },

    mergePeople: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ sourceId: string; targetId: string }>();
      sendJson(200, ctx.mergePeople(body.sourceId, body.targetId));
    },

    assignFace: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<FaceAssignPatch>();
      sendJson(200, ctx.assignFace(params.faceId, body));
    },

    assignFacesBatch: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<FaceAssignBatchPayload>();
      sendJson(200, ctx.assignFacesBatch(body));
    },

    excludeFacesFromReviewCluster: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ExcludeFacesFromReviewPayload>();
      sendJson(200, ctx.excludeFacesFromReviewCluster(body));
    },

    skipFacesFromReview: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<SkipFacesFromReviewPayload>();
      sendJson(200, ctx.skipFacesFromReview(body));
    },

    deleteFacesBatch: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<DeleteFacesBatchPayload>();
      sendJson(200, ctx.deleteFacesBatch(body));
    },

    includeFacesInReview: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<IncludeFacesInReviewPayload>();
      sendJson(200, ctx.includeFacesInReview(body));
    },

    getFaceMatchSuggestions: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getFaceMatchSuggestions(params.faceId));
    },

    createManualFace: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoId: string; box: FaceBox }>();
      sendJson(200, await ctx.createManualFace(body.photoId, body.box));
    },

    deleteFace: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.deleteFace(params.faceId));
    },

    updateFaceBox: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ box: FaceBox }>();
      sendJson(200, await ctx.updateFaceBox(params.faceId, body.box));
    },

    getFaceReviewQueue: async ({ ctx, url, sendJson }) => {
      const preview = {
        clusterThreshold: parseOptionalFloat(url.searchParams.get('clusterThreshold')),
        matchMinScore: parseOptionalFloat(url.searchParams.get('matchMinScore')),
        matchMinMargin: parseOptionalFloat(url.searchParams.get('matchMinMargin')),
      };
      const hasPreview =
        preview.clusterThreshold !== undefined ||
        preview.matchMinScore !== undefined ||
        preview.matchMinMargin !== undefined;
      sendJson(200, await ctx.getFaceReviewQueue(hasPreview ? preview : undefined));
    },

    refreshFaceReviewQueue: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.refreshFaceReviewQueue());
    },

    previewAutoAssignPass: async ({ ctx, url, sendJson }) => {
      const options = {
        minScore: parseOptionalFloat(url.searchParams.get('minScore')),
        minMargin: parseOptionalFloat(url.searchParams.get('minMargin')),
      };
      const hasOptions =
        options.minScore !== undefined || options.minMargin !== undefined;
      sendJson(200, ctx.previewAutoAssignPass(hasOptions ? options : undefined));
    },

    runAutoAssignPass: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AutoAssignPassOptions>();
      const hasOptions = body.minScore !== undefined || body.minMargin !== undefined;
      sendJson(200, await ctx.runAutoAssignPass(hasOptions ? body : undefined));
    },

    getReviewQueueStats: ({ ctx, sendJson }) => {
      sendJson(200, ctx.getReviewQueueStats());
    },

    acceptSuggestedTags: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AcceptTagsPayload>();
      sendJson(200, ctx.acceptSuggestedTags(body));
    },

    acceptSuggestedTagsBatch: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AcceptTagsBatchPayload>();
      sendJson(200, ctx.acceptSuggestedTagsBatch(body));
    },

    dismissSuggestedTagsBatch: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<DismissTagsBatchPayload>();
      sendJson(200, ctx.dismissSuggestedTagsBatch(body));
    },

    clearNsfwFlag: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ClearNsfwFlagPayload>();
      sendJson(200, ctx.clearNsfwFlag(body));
    },

    getCaptionProviderStatus: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.getCaptionProviderStatus());
    },

    getAgentProviderStatus: async ({ ctx, url, sendJson }) => {
      const probeFunctionCalling = url.searchParams.get('probeFunctionCalling') !== 'false';
      sendJson(200, await ctx.getAgentProviderStatus({ probeFunctionCalling }));
    },

    getAiCapabilityStatus: async ({ ctx, url, sendJson }) => {
      const probeFunctionCalling = url.searchParams.get('probeFunctionCalling') !== 'false';
      sendJson(200, await ctx.getAiCapabilityStatus({ probeFunctionCalling }));
    },

    getOllamaModels: async ({ ctx, url, sendJson }) => {
      const baseUrl = url.searchParams.get('baseUrl') ?? undefined;
      sendJson(200, await ctx.getOllamaModels(baseUrl));
    },

    synthesizeAssistantTts: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ text: string }>();
      try {
        sendJson(200, await ctx.synthesizeAssistantTts(body.text ?? ''));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    createAssistantVoiceSession: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').AssistantVoiceSessionRequest>();
      try {
        sendJson(200, await ctx.createAssistantVoiceSession(body ?? {}));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    runAssistantVoiceTool: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').AssistantVoiceToolRequest>();
      try {
        sendJson(200, await ctx.runAssistantVoiceTool(body));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    runAssistantChat: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AssistantChatRequest>();
      try {
        sendJson(200, await ctx.runAssistantChat(body));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(503, { error: message });
      }
    },

    confirmAssistantAction: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AssistantConfirmRequest>();
      try {
        sendJson(200, await ctx.confirmAssistantAction(body));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(503, { error: message });
      }
    },

    saveAssistantGeneratedImage: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').SaveAssistantGeneratedImageRequest>();
      sendJson(200, await ctx.saveAssistantGeneratedImage(body));
    },

    startGeneration: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').StartGenerationRequest>();
      try {
        sendJson(200, ctx.startGeneration(body));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    getGenerationStatus: async ({ ctx, params, sendJson }) => {
      try {
        sendJson(200, ctx.getGenerationStatus(params.jobId));
      } catch (err) {
        sendJson(404, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    getHardwareProfile: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.getHardwareProfile());
    },

    getModelInstallStatus: async ({ ctx, sendJson }) => {
      sendJson(200, ctx.getModelInstallStatus());
    },

    getCloudFaceStatus: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.getCloudFaceStatus());
    },

    downloadEnhancedModels: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.downloadEnhancedModels());
    },

    downloadNsfwModel: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.downloadNsfwModel());
    },
    downloadEmbeddedChatModel: async ({ ctx, readJsonBody, sendJson }) => {
      const body = (await readJsonBody<{ isMobile?: boolean }>().catch(() => ({}))) as {
        isMobile?: boolean;
      };
      sendJson(200, await ctx.downloadEmbeddedChatModel(Boolean(body.isMobile)));
    },

    hasEdits: ({ ctx, params, sendJson }) => {
      sendJson(200, { hasEdits: ctx.hasEdits(params.photoId) });
    },

    getEditProject: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getEditProject(params.photoId));
    },

    saveEditProject: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<EditorSavePayload>();
      sendJson(200, { ok: ctx.saveEditProject(body) });
    },

    revertEdits: ({ ctx, params, sendJson }) => {
      sendJson(200, { ok: ctx.revertEdits(params.photoId) });
    },

    rotatePhoto: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ direction?: import('../../src/shared/types').RotateDirection }>();
      if (body.direction !== 'cw' && body.direction !== 'ccw') {
        sendJson(400, { error: 'direction must be "cw" or "ccw"' });
        return;
      }
      sendJson(200, { ok: await ctx.rotatePhoto(params.photoId, body.direction) });
    },

    loadBaseImage: ({ params, sendJson }) => {
      sendJson(200, { url: `/api/media/edit-base/${params.photoId}` });
    },

    exportImage: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ExportOptions>();
      sendJson(200, await ctx.exportEditedImage(body));
    },
  };
}

export function createCustomHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    addLocation: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ path?: string; backup?: boolean }>();
      if (body.backup && body.path) {
        sendClientSettings(sendJson, ctx.addBackupLocation(body.path));
        return;
      }
      const dir = body.path ?? pickFolder();
      if (!dir) {
        sendClientSettings(sendJson, ctx.getSettings());
        return;
      }
      sendClientSettings(sendJson, await ctx.addLocation(dir));
    },

    addBackupLocation: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ path?: string; backup?: boolean }>();
      if (body.path) {
        sendClientSettings(sendJson, ctx.addBackupLocation(body.path));
        return;
      }
      sendClientSettings(sendJson, ctx.getSettings());
    },

    pickBackup: ({ sendJson }) => {
      sendJson(200, { path: pickBackup() });
    },
  };
}

export async function handleHttpOnlyRoute(
  route: HttpOnlyRoute,
  context: HttpHandlerContext & {
    sseClients: Set<ServerResponse>;
  },
): Promise<boolean> {
  const { ctx, req, res, readJsonBody, sendJson, sseClients } = context;

  switch (route.name) {
    case 'health':
      sendJson(200, { ok: true, photos: ctx.getIndexedCount() });
      return true;

    case 'events':
      res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        Connection: 'keep-alive',
      });
      res.write('\n');
      sseClients.add(res);
      req.on('close', () => sseClients.delete(res));
      return true;

    case 'locationsPick': {
      const body = await readJsonBody<{ defaultPath?: string }>();
      sendJson(200, { path: pickFolder(body.defaultPath) });
      return true;
    }

    case 'pickExportFolder': {
      const body = await readJsonBody<{ defaultPath?: string }>();
      sendJson(200, { path: pickFolder(body.defaultPath) });
      return true;
    }

    default:
      return false;
  }
}

export async function handleMediaRoute(
  route: MediaRoute,
  context: HttpHandlerContext,
): Promise<boolean> {
  const { ctx, req, res, params, url, sendJson } = context;

  switch (route.name) {
    case 'mediaThumb': {
      const result = await ctx.resolveThumbnail(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"thumb-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaFull': {
      const result = await ctx.resolveMedia(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const asDownload = url.searchParams.get('download') === '1';
      const downloadName = asDownload ? ctx.getPhotoDownloadName(params.id) ?? undefined : undefined;
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, downloadName, {
        ETag: `"media-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaMotion': {
      const result = await ctx.resolveMotion(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        ETag: `"motion-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaEditBase': {
      const result = await ctx.resolveEditBase(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      await streamFileToHttpResponse(req, res, result.path, result.contentType);
      return true;
    }

    case 'mediaFace': {
      const result = await ctx.resolveFaceCrop(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"face-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaPersonAvatar': {
      const result = await ctx.resolvePersonAvatar(params.id);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"person-avatar-${params.id}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaContactAvatar': {
      const result = await ctx.resolveContactAvatar(params.locationId, params.contactId);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const stat = await fs.promises.stat(result.path);
      await streamFileToHttpResponse(req, res, result.path, result.contentType, undefined, {
        'Cache-Control': 'public, max-age=31536000, immutable',
        ETag: `"contact-avatar-${params.locationId}-${params.contactId}-${stat.mtimeMs}"`,
      });
      return true;
    }

    case 'mediaVoicemailAudio': {
      const result = await ctx.resolveVoicemailAudio(params.locationId, params.entryId);
      if (!result) {
        sendJson(404, { error: 'Not found' });
        return true;
      }
      const download = url.searchParams.get('download') === '1';
      const fileName = download ? `voicemail-${params.entryId}${path.extname(result.path) || '.amr'}` : undefined;
      await streamFileToHttpResponse(req, res, result.path, result.contentType, fileName);
      return true;
    }

    case 'mediaAppFile': {
      const relativePath = url.searchParams.get('path');
      if (!relativePath) {
        sendJson(400, { error: 'Missing path query parameter' });
        return true;
      }
      try {
        const filePath = await ctx.resolvePhoneAppFile(params.locationId, params.appId, relativePath);
        const download = url.searchParams.get('download') === '1';
        const fileName = download ? path.basename(relativePath) : undefined;
        const contentType = guessMediaContentType(filePath) ?? 'application/octet-stream';
        await streamFileToHttpResponse(req, res, filePath, contentType, fileName);
      } catch (err) {
        sendJson(404, { error: err instanceof Error ? err.message : 'Not found' });
      }
      return true;
    }

    case 'generationPreview': {
      try {
        const preview = await ctx.getGenerationPreview(params.jobId);
        res.writeHead(200, {
          'Content-Type': preview.mimeType,
          'Content-Length': preview.buffer.length,
          'Cache-Control': 'no-cache',
        });
        res.end(preview.buffer);
      } catch {
        sendJson(404, { error: 'Preview not found' });
      }
      return true;
    }

    default:
      return false;
  }
}

export async function dispatchManifestRoute(
  route: ApiRouteDefinition,
  context: HttpHandlerContext,
  manifestHandlers: Record<string, HttpRouteHandler>,
  customHandlers: Record<string, HttpRouteHandler>,
): Promise<boolean> {
  const handler = manifestHandlers[route.name] ?? customHandlers[route.name];
  if (!handler) return false;
  await handler(context);
  return true;
}
