import type { HttpRouteHandler } from './types';

export function createPhoneHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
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

    getPhoneContactMedia: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.getPhoneContactMedia(params.locationId, params.contactId));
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

    getPhoneBrowserHistory: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneBrowserHistory(params.locationId, search));
    },

    getPhoneCalls: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneCalls(params.locationId, search));
    },

    getPhoneVoicemail: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      sendJson(200, await ctx.getPhoneVoicemail(params.locationId, search));
    },

    getPhoneApps: async ({ ctx, params, sendJson }) => {
      sendJson(200, await ctx.getPhoneApps(params.locationId));
    },

    getPhoneAppFiles: async ({ ctx, params, url, sendJson }) => {
      const pathPrefix = url.searchParams.get('path') ?? '';
      const limit = url.searchParams.get('limit');
      const offset = url.searchParams.get('offset');
      sendJson(
        200,
        await ctx.getPhoneAppFiles(params.locationId, params.appId, pathPrefix, {
          limit: limit ? Number(limit) : undefined,
          offset: offset ? Number(offset) : undefined,
        }),
      );
    },

    getPhoneAppChats: async ({ ctx, params, url, sendJson }) => {
      const search = url.searchParams.get('search') ?? undefined;
      const app = params.app as import('../../src/shared/types').PhoneAppReaderKind;
      sendJson(200, await ctx.getPhoneAppChats(params.locationId, app, search));
    },

    getPhoneAppMessages: async ({ ctx, params, url, sendJson }) => {
      const beforeId = url.searchParams.get('beforeId');
      const limit = url.searchParams.get('limit');
      const app = params.app as import('../../src/shared/types').PhoneAppReaderKind;
      sendJson(
        200,
        await ctx.getPhoneAppMessages(params.locationId, app, {
          chatId: params.chatId,
          beforeId: beforeId ?? undefined,
          limit: limit ? Number(limit) : undefined,
        }),
      );
    },

    exportPhoneBackups: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').PhoneBackupExportOptions>();
      sendJson(200, await ctx.exportPhoneBackups(body));
    },

    cancelPhoneBackupExport: async ({ ctx, sendJson }) => {
      ctx.cancelPhoneBackupExport();
      sendJson(200, { ok: true });
    },

    getPhotoMessageLink: ({ ctx, params, sendJson }) => {
      const link = ctx.getPhotoMessageLink(params.photoId);
      if (!link) {
        sendJson(404, { error: 'Not a message photo' });
        return;
      }
      sendJson(200, link);
    },
  };
}
