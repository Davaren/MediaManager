import type {
  FindSimilarOptions,
  PhotoMetadataUpdate,
  PhotosQueryOptions,
} from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createPhotosHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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

    syncPhotos: ({ ctx, url, sendJson }) => {
      const since = Number(url.searchParams.get('since') ?? 0);
      sendJson(200, ctx.syncPhotos(since));
    },

    downloadBackupPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoIds: string[]; destDir: string }>();
      sendJson(200, await ctx.downloadBackupPhotos(body.photoIds, body.destDir));
    },

    findSimilar: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ photoId: string; options?: FindSimilarOptions }>();
      sendJson(200, await ctx.findSimilar(body.photoId, body.options));
    },

    trashPhotos: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ ids: string[]; cleanupEmptyDirs?: boolean }>();
      sendJson(200, await ctx.trashPhotos(body.ids, { cleanupEmptyDirs: body.cleanupEmptyDirs }));
    },

    getPhotoAnalysis: ({ ctx, params, sendJson }) => {
      sendJson(200, ctx.getPhotoAnalysis(params.id));
    },
  };
}
