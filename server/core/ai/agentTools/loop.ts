import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantSessionState,
  AiSettings,
  PhotoSummary,
} from '../../../../src/shared/types';
import type { AssistantMessageBlock } from '../../../../src/shared/agentBlocks';
import type { AgentToolId } from '../../../../src/shared/agentTools';
import { validateToolArgs } from './registry';
import { executeTool, type LibraryAssistantDeps } from './execute';
import {
  buildBlocksFromResponse,
  finalizeTurnBlocks,
  mergeResponseBlocks,
  type PresentationContext,
} from './presentation';
import {
  normalizeGenerationToolArgs,
  shouldChainImageToVideo,
  extractVideoMotionPrompt,
} from './agentLoop';
import type { AssistantTurnContext } from '../../../../src/shared/assistantRunner';
import { runSingleShotAssistant } from '../../../../src/shared/assistantRunner';
import type { RoutedToolCall } from '../../../../src/shared/assistantIntentRouter';
import { waitForGenerationJob } from '../generationJobs';
import { completeChatWithTools } from '../providers/registry';
import type { AgentCompletionOutcome, AgentConversationMessage } from '../remoteLlmClient';

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface AgentLoopOptions {
  ai: AiSettings;
  deps: LibraryAssistantDeps;
  request: AssistantChatRequest;
  userMessage: string;
  session: AssistantSessionState | undefined;
  turn: AssistantTurnContext;
}

export interface SingleShotTurnOptions extends AgentLoopOptions {
  suggestedTool: AgentToolId;
}

function samplePhotosFromSession(
  deps: LibraryAssistantDeps,
  session?: AssistantSessionState,
): PhotoSummary[] {
  const ids = session?.lastSamplePhotos ?? [];
  if (ids.length === 0) return [];
  const result = deps.queryPhotos({
    photoIds: ids.map((p) => p.id),
    limit: ids.length,
  });
  return result.sections.flatMap((s) => s.photos);
}

function presentationContext(
  deps: LibraryAssistantDeps,
  response: AssistantChatResponse,
  turn: AssistantTurnContext,
  session?: AssistantSessionState,
): PresentationContext {
  const sample =
    session?.lastSamplePhotos?.length
      ? samplePhotosFromSession(deps, session ?? response.sessionState)
      : undefined;
  return { deps, people: turn.people, samplePhotos: sample };
}

async function runSingleTool(
  toolCall: ToolCall,
  opts: AgentLoopOptions,
  session: AssistantSessionState | undefined,
): Promise<{ response: AssistantChatResponse; session: AssistantSessionState | undefined }> {
  const args =
    toolCall.tool === 'generateMedia'
      ? normalizeGenerationToolArgs(toolCall.args, opts.userMessage, session)
      : toolCall.args;
  const validated = validateToolArgs(toolCall.tool as AgentToolId, args);
  if (!validated.ok) {
    return {
      response: { reply: validated.error, toolUsed: toolCall.tool, blocks: [] },
      session,
    };
  }

  const response = await executeTool(
    { tool: toolCall.tool, args: validated.args },
    opts.ai,
    opts.deps,
    opts.userMessage,
    opts.request.scopeLocationIds,
    session,
    opts.request.context,
    opts.turn,
  );

  return { response, session: response.sessionState ?? session };
}

export async function runDirectAgentTool(
  opts: AgentLoopOptions,
  toolCall: ToolCall,
): Promise<AssistantChatResponse> {
  const { response, session } = await runSingleTool(toolCall, opts, opts.session);
  const ctx = presentationContext(opts.deps, response, opts.turn, session);
  const blocks = mergeResponseBlocks([], response, toolCall.tool, ctx);
  return {
    ...response,
    reply: response.reply,
    blocks: finalizeTurnBlocks(blocks, response.reply),
    sessionState: session,
  } as AssistantChatResponse;
}

async function autoChainGenerateVideo(
  imageJobId: string,
  opts: SingleShotTurnOptions,
  session: AssistantSessionState | undefined,
): Promise<AssistantChatResponse> {
  const finished = await waitForGenerationJob(imageJobId);
  if (!finished || finished.status === 'failed') {
    return {
      reply: finished?.error ?? 'Image generation failed before video could start.',
      toolUsed: 'generateMedia',
      sessionState: session,
    };
  }
  const previewUrl = finished.previewUrl ?? `/api/ai/generate/${imageJobId}/preview`;
  const motionPrompt =
    extractVideoMotionPrompt(opts.userMessage) ??
    'natural motion bringing the scene to life';
  const videoCall: ToolCall = {
    tool: 'generateMedia',
    args: {
      kind: 'video',
      prompt: motionPrompt,
      referenceGeneratedImage: true,
    },
  };
  const { response: videoResponse, session: nextSession } = await runSingleTool(
    videoCall,
    opts,
    {
      ...session,
      lastGeneratedImage: {
        jobId: imageJobId,
        url: previewUrl,
        prompt: opts.userMessage,
      },
    },
  );
  const ctx = presentationContext(opts.deps, videoResponse, opts.turn, nextSession);
  const blocks = mergeResponseBlocks([], videoResponse, 'generateMedia', ctx);
  return {
    ...videoResponse,
    reply: videoResponse.reply,
    blocks: finalizeTurnBlocks(blocks, videoResponse.reply),
    sessionState: nextSession,
  } as AssistantChatResponse;
}

export async function runSingleShotAssistantTurn(
  opts: SingleShotTurnOptions,
): Promise<AssistantChatResponse> {
  const response = await runSingleShotAssistant({
    ai: opts.ai,
    request: opts.request,
    userMessage: opts.userMessage,
    session: opts.session,
    turn: opts.turn,
    suggestedTool: opts.suggestedTool,
    deps: {
      completeChat: async (messages, tools, settings, completeOpts) => {
        const outcome: AgentCompletionOutcome = await completeChatWithTools(
          messages as AgentConversationMessage[],
          tools as Parameters<typeof completeChatWithTools>[1],
          settings,
          completeOpts,
        );
        return outcome;
      },
      executeTool: async (toolCall: RoutedToolCall, ai, turn, userMessage, session) => {
        const loopOpts: AgentLoopOptions = {
          ai,
          deps: opts.deps,
          request: opts.request,
          userMessage,
          session,
          turn,
        };
        const direct = await runDirectAgentTool(loopOpts, toolCall);
        const imageJobId =
          direct.pendingGeneration?.jobId ?? direct.sessionState?.lastGeneratedImage?.jobId;
        if (
          toolCall.tool === 'generateMedia' &&
          toolCall.args.kind === 'image' &&
          shouldChainImageToVideo(userMessage) &&
          imageJobId
        ) {
          return autoChainGenerateVideo(imageJobId, opts, direct.sessionState);
        }
        return direct;
      },
    },
  });
  return response;
}

export { resolveReferencePhotoId } from './agentLoop';
