import type {
  DupeScanOptions,
  ImageRepairOptions,
  ImageStraightenOptions,
  MetadataEmbedScope,
  OrganizeOptions,
  OrganizePlan,
} from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createToolsHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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
  };
}
