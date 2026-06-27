import { sendClientSettings } from './shared';
import type { HttpRouteHandler } from './types';

export function createLocationsHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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
  };
}
