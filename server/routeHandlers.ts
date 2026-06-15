import type { IncomingMessage, ServerResponse } from 'http';
import type {
  AcceptTagsPayload,
  AcceptTagsBatchPayload,
  DismissTagsBatchPayload,
  AiSettings,
  AnalyzeOptions,
  DupeScanOptions,
  EditorSavePayload,
  ExportOptions,
  FaceAssignPatch,
  FaceAssignBatchPayload,
  ExcludeFacesFromReviewPayload,
  FaceBox,
  FindSimilarOptions,
  ImageRepairOptions,
  OrganizeOptions,
  OrganizePlan,
  PhotoMetadataUpdate,
  PhotosQueryOptions,
  ThemePreference,
} from '../src/shared/types';
import type { ApiRouteDefinition, HttpOnlyRoute, MediaRoute } from '../src/shared/routes';
import { MediaManagerContext } from './core/context';
import * as fs from 'fs';
import { streamFileToHttpResponse } from './core/mediaServe';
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

export function createManifestHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    getSettings: ({ ctx, sendJson }) => {
      sendJson(200, ctx.getSettings());
    },

    setTheme: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ theme: ThemePreference }>();
      sendJson(200, ctx.setTheme(body.theme));
    },

    updateAiSettings: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<Partial<AiSettings>>();
      sendJson(200, ctx.updateAiSettings(body));
    },

    unlockLocation: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ password: string; rememberPassword?: boolean }>();
      sendJson(
        200,
        await ctx.unlockLocation(params.id, body.password ?? '', body.rememberPassword ?? false),
      );
    },

    getLocationStatus: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getLocationStatus(params.id));
    },

    renameLocation: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ label?: string }>();
      sendJson(200, ctx.renameLocation(params.id, body.label ?? ''));
    },

    removeLocation: ({ ctx, params, url, sendJson }) => {
      const purgeArtifacts =
        url.searchParams.get('purgeArtifacts') === '1' ||
        url.searchParams.get('purgeArtifacts') === 'true';
      sendJson(200, ctx.removeLocation(params.id, { purgeArtifacts }));
    },

    rescanLocation: ({ ctx, params, sendJson }) => {
      ctx.rescanLocation(params.id);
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

    exportPhoneBackup: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ destDir: string }>();
      sendJson(200, await ctx.exportPhoneBackup(params.locationId, body.destDir));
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

    getPhoto: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhoto(params.id));
    },

    getPhotoMetadata: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhotoMetadata(params.id) ?? {});
    },

    updatePhotoMetadata: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<PhotoMetadataUpdate>();
      sendJson(200, ctx.updatePhotoMetadata(params.id, body));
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
      ctx.validateManagedFolder(picked);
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

    scanDupes: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<DupeScanOptions>();
      sendJson(200, await ctx.scanDupes(body));
    },

    cancelDupes: ({ ctx, sendJson }) => {
      ctx.cancelDupes();
      sendJson(200, { ok: true });
    },

    trashPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ ids: string[] }>();
      sendJson(200, await ctx.trashPhotos(body.ids));
    },

    repairImages: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<ImageRepairOptions>();
      sendJson(200, await ctx.repairImages(body));
    },

    cancelImageRepair: ({ ctx, sendJson }) => {
      ctx.cancelImageRepair();
      sendJson(200, { ok: true });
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

    listPeople: ({ ctx, sendJson }) => {
      sendJson(200, ctx.listPeople());
    },

    listPersonFaces: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.listPersonFaces(params.personId));
    },

    getPersonDetail: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPersonDetail(params.personId));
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

    createManualFace: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoId: string; box: FaceBox }>();
      sendJson(200, await ctx.createManualFace(body.photoId, body.box));
    },

    deleteFace: ({ ctx, params, sendJson }) => {
      ctx.deleteFace(params.faceId);
      sendJson(200, { ok: true });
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

    getCaptionProviderStatus: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.getCaptionProviderStatus());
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
        sendJson(200, ctx.addBackupLocation(body.path));
        return;
      }
      const dir = body.path ?? pickFolder();
      if (!dir) {
        sendJson(200, ctx.getSettings());
        return;
      }
      sendJson(200, ctx.addLocation(dir));
    },

    addBackupLocation: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ path?: string; backup?: boolean }>();
      if (body.path) {
        sendJson(200, ctx.addBackupLocation(body.path));
        return;
      }
      sendJson(200, ctx.getSettings());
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
