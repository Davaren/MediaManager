import type { PhotosQueryOptions } from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createGeoHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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
      const body = await readJsonBody<Partial<import('../../src/shared/types').GeoSettings>>();
      sendJson(200, ctx.updateGeoSettings(body));
    },
  };
}
