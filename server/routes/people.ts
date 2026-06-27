import type {
  AcceptTagsBatchPayload,
  AcceptTagsPayload,
  AutoAssignPassOptions,
  ClearNsfwFlagPayload,
  DismissTagsBatchPayload,
  DeleteFacesBatchPayload,
  ExcludeFacesFromReviewPayload,
  FaceAssignBatchPayload,
  FaceAssignPatch,
  FaceBox,
  IncludeFacesInReviewPayload,
  SkipFacesFromReviewPayload,
} from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

function parseOptionalFloat(value: string | null): number | undefined {
  if (value === null || value === '') return undefined;
  const n = parseFloat(value);
  return Number.isFinite(n) ? n : undefined;
}

export function createPeopleHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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

    listCharacterReferenceSheets: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.listCharacterReferenceSheets(params.personId));
    },

    getCharacterReferenceSheet: ({ ctx, params, sendJson }) => {
      const sheet = ctx.getCharacterReferenceSheet(params.personId, params.eraKey);
      if (!sheet) {
        sendJson(404, { error: 'Character sheet not found.' });
        return;
      }
      sendJson(200, sheet);
    },

    buildCharacterReferenceSheet: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/characterSheet').CharacterSheetBuildRequest>();
      const result = await ctx.buildCharacterReferenceSheet(params.personId, body);
      if ('error' in result) {
        sendJson(400, result);
        return;
      }
      sendJson(200, result);
    },

    setCharacterReferenceSheetActive: async ({ ctx, params, sendJson }) => {
      try {
        sendJson(200, ctx.setCharacterReferenceSheetActive(params.personId, params.eraKey));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    renameCharacterReferenceSheetLabel: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ label: string }>();
      try {
        sendJson(
          200,
          ctx.renameCharacterReferenceSheetLabel(params.personId, params.eraKey, body.label),
        );
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    assignCharacterReferenceSheetSlot: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body =
        await readJsonBody<import('../../src/shared/characterSheet').CharacterSheetSlotAssignRequest>();
      const result = await ctx.assignCharacterReferenceSheetSlot(
        params.personId,
        params.eraKey,
        params.slotKey,
        body,
      );
      if ('error' in result) {
        sendJson(400, result);
        return;
      }
      sendJson(200, result);
    },

    deleteCharacterReferenceSheet: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.deleteCharacterReferenceSheet(params.personId, params.eraKey));
    },

    normalizeCharacterReferenceSheet: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body =
        await readJsonBody<import('../../src/shared/characterSheet').CharacterSheetNormalizeRequest>();
      const result = await ctx.normalizeCharacterReferenceSheet(params.personId, params.eraKey, body);
      if ('error' in result) {
        sendJson(400, result);
        return;
      }
      sendJson(200, result);
    },

    getCharacterSheetNormalizeProgress: ({ ctx, params, sendJson }) => {
      const progress = ctx.getCharacterSheetNormalizeProgress(params.taskId);
      if (!progress) {
        sendJson(404, { error: 'Task not found.' });
        return;
      }
      sendJson(200, progress);
    },

    cancelCharacterSheetNormalize: ({ ctx, params, sendJson }) => {
      sendJson(200, { ok: ctx.cancelCharacterSheetNormalize(params.taskId) });
    },

    regenerateCharacterReferenceSheetSlot: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body =
        await readJsonBody<{ normalization?: import('../../src/shared/characterSheet').CharacterSheetNormalizationOptions }>();
      const result = await ctx.regenerateCharacterReferenceSheetSlot(
        params.personId,
        params.eraKey,
        params.slotKey,
        body.normalization,
      );
      if ('error' in result) {
        sendJson(400, result);
        return;
      }
      sendJson(200, result);
    },

    exportCharacterReferenceSheet: async ({ ctx, params, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ destPath: string }>();
      try {
        sendJson(
          200,
          await ctx.exportCharacterReferenceSheet(params.personId, params.eraKey, body.destPath),
        );
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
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

    reembedFaces: async ({ ctx, sendJson }) => {
      sendJson(200, await ctx.startReembedFaces());
    },
  };
}
