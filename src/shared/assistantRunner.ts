import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantScreenContext,
  AssistantSessionState,
  AiSettings,
  ManagedLocation,
  PersonWithStats,
} from './types';
import type { AgentToolId } from './agentTools';
import { buildAssistantLlmPrompt } from './agentPrompt';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
} from './generationReference';
import { buildSummarySystemSection, planHistoryCompaction } from './assistantHistory';
import { mergeSearchFilters } from './assistantSearch';
import {
  extractVideoMotionPrompt,
  shouldChainImageToVideo,
  shouldUseLastGeneratedImage,
  routeAssistantNl,
  routeAssistantIntent,
  type RoutedToolCall,
} from '@modules/assistant/nl';
import { buildOpenAiToolForId, toolIdFromName } from './agentToolsRegistry';
import { isEmbeddedChatProvider } from './aiProviders';

export interface AssistantTurnContext {
  people: PersonWithStats[];
  locations: ManagedLocation[];
  scopeLocationIds?: string[];
  screenContext?: AssistantScreenContext;
}

export interface SingleShotCompleteChat {
  (
    messages: Array<{ role: string; content: string; tool_calls?: unknown }>,
    tools: unknown[],
    settings: AiSettings,
    options?: { isMobile?: boolean; maxNewTokens?: number },
  ): Promise<{
    ok: boolean;
    error?: string;
    content?: string | null;
    toolCalls?: Array<{ id: string; function: { name: string; arguments: string } }>;
  }>;
}

export interface SingleShotRunnerDeps {
  executeTool: (
    toolCall: RoutedToolCall,
    ai: AiSettings,
    turn: AssistantTurnContext,
    userMessage: string,
    session?: AssistantSessionState,
  ) => Promise<AssistantChatResponse>;
  completeChat: SingleShotCompleteChat;
}

export interface SingleShotRunnerOptions {
  ai: AiSettings;
  request: AssistantChatRequest;
  userMessage: string;
  session?: AssistantSessionState;
  turn: AssistantTurnContext;
  deps: SingleShotRunnerDeps;
  suggestedTool?: AgentToolId;
}

function parseToolCallArgs(raw: string): Record<string, unknown> {
  try {
    const parsed = JSON.parse(raw || '{}');
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return parsed as Record<string, unknown>;
    }
  } catch {
    // fall through
  }
  return {};
}

function applyQueryMerge(
  toolCall: RoutedToolCall,
  userMessage: string,
  session: AssistantSessionState | undefined,
  people: PersonWithStats[],
): RoutedToolCall {
  if (toolCall.tool !== 'queryLibrary') return toolCall;
  return {
    tool: toolCall.tool,
    args: mergeSearchFilters(userMessage, toolCall.args, session, people),
  };
}

function applyGenerationOverrides(
  toolCall: RoutedToolCall,
  userMessage: string,
  session: AssistantSessionState | undefined,
  context?: AssistantScreenContext,
): RoutedToolCall {
  if (toolCall.tool !== 'generateMedia') return toolCall;
  if (shouldChainImageToVideo(userMessage)) {
    return {
      tool: 'generateMedia',
      args: { ...toolCall.args, kind: 'image' },
    };
  }
  if (shouldUseLastGeneratedImage(session, userMessage, context)) {
    const motionPrompt =
      extractVideoMotionPrompt(userMessage) ?? 'natural motion bringing the scene to life';
    return {
      tool: 'generateMedia',
      args: {
        kind: 'video',
        prompt: motionPrompt,
        referenceGeneratedImage: true,
      },
    };
  }
  const fromContext = context?.selectedPhotoIds?.filter((id) => id.trim().length > 0);
  const hasReferencePhotoIds =
    Array.isArray(toolCall.args.referencePhotoIds) && toolCall.args.referencePhotoIds.length > 0;
  if (!hasReferencePhotoIds && fromContext?.length) {
    const max = context?.personId
      ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR
      : MAX_SELECTED_REFERENCE_PHOTOS;
    return {
      tool: 'generateMedia',
      args: {
        ...toolCall.args,
        referencePhotoIds: fromContext.slice(0, max),
      },
    };
  }
  return toolCall;
}

export async function runSingleShotAssistant(
  opts: SingleShotRunnerOptions,
): Promise<AssistantChatResponse> {
  const { ai, request, userMessage, session, turn, deps, suggestedTool = 'queryLibrary' } = opts;
  const embedded = isEmbeddedChatProvider(ai);
  const compaction = planHistoryCompaction(request.messages, session, { embedded });
  const systemContent =
    buildAssistantLlmPrompt(ai, turn.people, turn.locations, request.context, session, {
      embedded,
    }) + buildSummarySystemSection(session?.conversationSummary);

  const toolDef = buildOpenAiToolForId(suggestedTool, ai);
  const tools = toolDef ? [toolDef] : [];

  const messages = [
    { role: 'system' as const, content: systemContent },
    ...compaction.recentMessages.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
  ];

  const completion = await deps.completeChat(messages, tools, ai, { isMobile: embedded });

  if (!completion.ok) {
    return { reply: completion.error ?? 'Assistant failed.', sessionState: session };
  }

  if (!completion.toolCalls?.length) {
    return {
      reply: completion.content?.trim() || "I couldn't process that — try rephrasing.",
      sessionState: session,
    };
  }

  const tc = completion.toolCalls[0]!;
  const toolId = toolIdFromName(tc.function.name) ?? suggestedTool;

  let toolCall: RoutedToolCall = {
    tool: toolId,
    args: parseToolCallArgs(tc.function.arguments),
  };
  toolCall = applyQueryMerge(toolCall, userMessage, session, turn.people);
  toolCall = applyGenerationOverrides(toolCall, userMessage, session, request.context);

  return deps.executeTool(toolCall, ai, turn, userMessage, session);
}

export { routeAssistantNl, routeAssistantIntent };
