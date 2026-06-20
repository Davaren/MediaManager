import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  AiSettings,
  PhotosQueryOptions,
} from '../../../src/shared/types';
import {
  buildActiveFiltersSummary,
  computeSuggestedFollowUps,
  formatSearchReply,
  isClearSessionIntent,
  isUndoIntent,
  popSearchHistory,
} from '../../../src/shared/assistantSearch';
import {
  buildSummarySystemSection,
  planHistoryCompaction,
} from '../../../src/shared/assistantHistory';
import { isAiCapabilityEnabled, isLibraryAssistantSearchEnabled } from '../../../src/shared/aiCapabilities';
import { isEmbeddedChatProvider } from '../../../src/shared/aiProviders';
import { aiSettingsForProviderCall } from './aiModalitySettings';
import { normalizeAiSettings } from './aiSettingsMigration';
import { agentSemaphore } from '../semaphore';
import { confirmPendingAction, executeTool, type LibraryAssistantDeps } from './agentTools/execute';
import { runDirectAgentTool, runSingleShotAssistantTurn } from './agentTools/loop';
import { routeAssistantIntent } from '../../../src/shared/assistantIntentRouter';
import type { AssistantTurnContext } from '../../../src/shared/assistantRunner';
import { summarizeConversationHistory } from './assistantHistory';

export type { LibraryAssistantDeps } from './agentTools/execute';

const ASSISTANT_TIMING = process.env.ASSISTANT_TIMING === '1';

function isDirectRouteReadOnly(tool: string): boolean {
  return tool === 'queryLibrary' || tool === 'listLibrary' || tool === 'describeMedia';
}

export async function runLibraryAssistantTurn(
  request: AssistantChatRequest,
  settings: AiSettings,
  deps: LibraryAssistantDeps,
): Promise<AssistantChatResponse> {
  const started = Date.now();
  const ai = normalizeAiSettings(settings);
  const chatAi = aiSettingsForProviderCall(ai, 'chat');
  if (!isLibraryAssistantSearchEnabled(ai) && !isAiCapabilityEnabled(ai, 'libraryAssistantChat')) {
    throw new Error('Library Assistant is disabled. Enable it in Settings → AI.');
  }

  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
  if (!lastUser?.content.trim()) {
    throw new Error('Message is required');
  }

  const people = deps.listPeople();
  const locations = deps.getLocations();
  const userMessage = lastUser.content.trim();
  let session = request.sessionState;

  const turn: AssistantTurnContext = {
    people,
    locations,
    scopeLocationIds: request.scopeLocationIds,
    screenContext: request.context,
  };

  if (isUndoIntent(userMessage)) {
    const popped = popSearchHistory(session);
    if (popped) {
      session = popped.session;
      const options = popped.entry.filters as PhotosQueryOptions;
      const total = deps.queryPhotosCount(options);
      return {
        reply: `Restored previous search. ${formatSearchReply(options, total, people)}`,
        suggestedFilters: options,
        resultCount: total,
        toolUsed: 'queryLibrary',
        sessionState: session,
        activeFiltersSummary: buildActiveFiltersSummary(options, people),
        suggestedFollowUps: computeSuggestedFollowUps(options, total, request.context),
      };
    }
  }

  if (isClearSessionIntent(userMessage)) {
    return {
      reply: 'Search session cleared.',
      sessionState: undefined,
      toolUsed: 'queryLibrary',
    };
  }

  const routed = routeAssistantIntent({
    message: userMessage,
    people,
    locations,
    context: request.context,
    session,
  });

  const runTurn = async (): Promise<AssistantChatResponse> => {
    if (routed.kind === 'session') {
      return routed.response;
    }

    if (routed.kind === 'direct') {
      const loopOpts = {
        ai: chatAi,
        deps,
        request: { ...request, sessionState: session },
        userMessage,
        session,
        turn,
      };
      const response = await runDirectAgentTool(loopOpts, routed.toolCall);
      if (ASSISTANT_TIMING) {
        console.log(
          `[assistant] route=direct tool=${routed.toolCall.tool} totalMs=${Date.now() - started} llmMs=0`,
        );
      }
      return response;
    }

    if (routed.kind === 'llm') {
      if (
        !isAiCapabilityEnabled(ai, 'libraryAssistantChat') ||
        (!isEmbeddedChatProvider(ai) && !ai.remoteLlmAgentModel?.trim())
      ) {
        return {
          reply:
            'I can search your library locally, but that question needs a chat model. Try rephrasing as a filter (e.g. "photos of Mom from 2024") or enable Assistant chat in Settings → AI.',
          sessionState: session,
        };
      }
    }

    const compactionPlan = planHistoryCompaction(request.messages, session, {
      embedded: isEmbeddedChatProvider(ai),
    });

    if (compactionPlan.toSummarize.length > 0 && !isEmbeddedChatProvider(ai)) {
      const summary = await summarizeConversationHistory(compactionPlan, ai);
      if (summary) {
        session = {
          ...session,
          conversationSummary: summary,
          summarizedMessageCount: compactionPlan.nextSummarizedMessageCount,
        };
      } else {
        console.warn('[assistant] conversation summarization failed; using recent messages only');
      }
    }

    const llmStarted = Date.now();
    const response = await runSingleShotAssistantTurn({
      ai: chatAi,
      deps,
      request: {
        ...request,
        messages: compactionPlan.recentMessages,
        sessionState: session,
      },
      userMessage,
      session,
      turn,
      suggestedTool: routed.kind === 'llm' ? routed.suggestedTool : 'queryLibrary',
    });

    if (ASSISTANT_TIMING) {
      const toolName = routed.kind === 'llm' ? routed.suggestedTool : '';
      console.log(
        `[assistant] route=llm tool=${response.toolUsed ?? toolName} totalMs=${Date.now() - started} llmMs=${Date.now() - llmStarted}`,
      );
    }
    return response;
  };

  if (routed.kind === 'direct' && isDirectRouteReadOnly(routed.toolCall.tool)) {
    return runTurn();
  }

  return agentSemaphore.acquire(runTurn);
}

export async function confirmAssistantAction(
  request: AssistantConfirmRequest,
  settings: AiSettings,
  deps: LibraryAssistantDeps,
): Promise<AssistantConfirmResponse> {
  const ai = normalizeAiSettings(settings);
  if (!isAiCapabilityEnabled(ai, 'libraryAssistantChat')) {
    throw new Error('Library Assistant chat is disabled. Enable it in Settings → AI.');
  }
  if (!request.actionId?.trim()) {
    throw new Error('actionId is required');
  }

  const result = await confirmPendingAction(request.actionId.trim(), ai, deps);
  return { ok: true, reply: result.reply };
}

export { resolvePersonNames } from '../../../src/shared/assistantSearch';
