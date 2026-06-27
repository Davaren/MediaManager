import type { AnalyzeOptions } from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createAiHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    syncAiData: ({ ctx, url, sendJson }) => {
      const since = Number(url.searchParams.get('since') ?? 0);
      sendJson(200, ctx.syncAiData(since));
    },

    startAnalysis: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AnalyzeOptions>();
      sendJson(200, await ctx.startAnalysis(body));
    },

    cancelAnalysis: ({ ctx, sendJson }) => {
      ctx.cancelAnalysis();
      sendJson(200, { ok: true });
    },

    getPhotoAnalysis: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhotoAnalysis(params.id));
    },

    clearAllPlaceholders: ({ ctx, sendJson }) => {
      sendJson(200, ctx.clearAllPlaceholders());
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
  };
}
