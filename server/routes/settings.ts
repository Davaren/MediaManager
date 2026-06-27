import type { AiSettings, ClearCacheRequest, Settings, ThemePreference } from '../../src/shared/types';
import type { HttpRouteHandler } from './types';
import { sendClientSettings } from './shared';

export function createSettingsHttpHandlers(): Record<string, HttpRouteHandler> {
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
            'embedMetadataOnSave' | 'hideLivePhotoCompanions' | 'hideNsfw' | 'scanOnLoad' | 'preserveAppleOriginalsOnExport'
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
  };
}
