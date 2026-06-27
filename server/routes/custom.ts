import { pickFolder, pickBackup } from '../dialog';
import { sendClientSettings } from './shared';
import type { HttpRouteHandler } from './types';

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
