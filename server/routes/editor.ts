import type { EditorSavePayload, ExportOptions } from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createEditorHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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
