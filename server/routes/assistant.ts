import type {
  AssistantChatRequest,
  AssistantConfirmRequest,
} from '../../src/shared/types';
import type { HttpRouteHandler } from './types';

export function createAssistantHttpHandlers(): Record<string, HttpRouteHandler> {
  return {
    synthesizeAssistantTts: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<{ text: string }>();
      try {
        sendJson(200, await ctx.synthesizeAssistantTts(body.text ?? ''));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    createAssistantVoiceSession: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').AssistantVoiceSessionRequest>();
      try {
        sendJson(200, await ctx.createAssistantVoiceSession(body ?? {}));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    runAssistantVoiceTool: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').AssistantVoiceToolRequest>();
      try {
        sendJson(200, await ctx.runAssistantVoiceTool(body));
      } catch (err) {
        sendJson(503, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    runAssistantChat: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AssistantChatRequest>();
      try {
        sendJson(200, await ctx.runAssistantChat(body));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(503, { error: message });
      }
    },

    confirmAssistantAction: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<AssistantConfirmRequest>();
      try {
        sendJson(200, await ctx.confirmAssistantAction(body));
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        sendJson(503, { error: message });
      }
    },

    saveAssistantGeneratedImage: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').SaveAssistantGeneratedImageRequest>();
      sendJson(200, await ctx.saveAssistantGeneratedImage(body));
    },

    startGeneration: async ({ ctx, readJsonBody, sendJson }) => {
      const body = await readJsonBody<import('../../src/shared/types').StartGenerationRequest>();
      try {
        sendJson(200, ctx.startGeneration(body));
      } catch (err) {
        sendJson(400, { error: err instanceof Error ? err.message : String(err) });
      }
    },

    getGenerationStatus: async ({ ctx, params, sendJson }) => {
      try {
        sendJson(200, ctx.getGenerationStatus(params.jobId));
      } catch (err) {
        sendJson(404, { error: err instanceof Error ? err.message : String(err) });
      }
    },
  };
}
