import type { AgentTextMessage } from '../remoteLlmClient';
import type { AssistantChatResponse, AssistantSessionState } from '../../../../src/shared/types';
import { coerceAgentToolArgs } from '../../../../src/shared/agentSchemas';
import {
  extractVideoMotionPrompt,
  isAnimateLastGeneratedImageIntent,
  isImageGenerationIntent,
  isMediaGenerationIntent,
  isVideoGenerationIntent,
  refersToLibraryFocusPhoto,
  shouldChainImageToVideo,
  shouldUseLastGeneratedImage,
} from '../../../../src/shared/assistantGenerationIntents';

export {
  extractVideoMotionPrompt,
  isAnimateLastGeneratedImageIntent,
  isImageGenerationIntent,
  isMediaGenerationIntent,
  isVideoGenerationIntent,
  refersToLibraryFocusPhoto,
  shouldChainImageToVideo,
  shouldUseLastGeneratedImage,
};

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export interface AgentSamplePhoto {
  id: string;
  name: string;
}

const GENERATION_PROMPT_ALIASES = ['message', 'description', 'text', 'query'] as const;

/** Fill missing prompt on generateMedia when the model omits or misnames it. */
export function normalizeGenerationToolArgs(
  args: Record<string, unknown>,
  userMessage?: string,
  session?: AssistantSessionState,
): Record<string, unknown> {
  const normalized = { ...args };
  let prompt = typeof normalized.prompt === 'string' ? normalized.prompt.trim() : '';
  if (!prompt) {
    for (const key of GENERATION_PROMPT_ALIASES) {
      const alt = normalized[key];
      if (typeof alt === 'string' && alt.trim()) {
        prompt = alt.trim();
        break;
      }
    }
  }
  if (!prompt && userMessage?.trim() && shouldUseLastGeneratedImage(session, userMessage)) {
    prompt =
      extractVideoMotionPrompt(userMessage) ?? 'natural motion bringing the scene to life';
  }
  if (!prompt && userMessage?.trim() && isMediaGenerationIntent(userMessage)) {
    prompt = userMessage.trim();
  }
  if (prompt) normalized.prompt = prompt;

  const coerced = coerceAgentToolArgs(normalized);
  return coerced as Record<string, unknown>;
}

export function shouldEndLoopAfterTool(
  toolId: string,
  userMessage: string,
  response?: AssistantChatResponse,
): boolean {
  if (toolId === 'generateMedia') {
    const kind = response?.pendingGeneration?.kind ?? response?.generatedMedia?.type;
    if (kind === 'video') return true;
    if (kind === 'image' && !shouldChainImageToVideo(userMessage)) return true;
    return Boolean(response?.pendingGeneration) || Boolean(response?.generatedMedia);
  }
  return false;
}

export function shouldInjectGeneratedImageReference(
  toolId: string,
  userMessage: string,
  session?: AssistantSessionState,
  context?: { focusPhotoId?: string },
): boolean {
  if (toolId !== 'generateMedia' || !session?.lastGeneratedImage) return false;
  return (
    shouldChainImageToVideo(userMessage) ||
    shouldUseLastGeneratedImage(session, userMessage, context)
  );
}

export function buildGenerationChainToolPayload(
  toolId: string,
  response: AssistantChatResponse,
  userMessage: string,
): Record<string, unknown> | undefined {
  if (
    toolId !== 'generateMedia' ||
    !shouldChainImageToVideo(userMessage) ||
    (response.pendingGeneration?.kind !== 'image' && response.generatedMedia?.type !== 'image')
  ) {
    return undefined;
  }
  return {
    referenceGeneratedImage: true,
    continuationHint:
      'Image job started. Chain generateMedia kind video with referenceGeneratedImage when ready.',
  };
}

export function isChainableIntermediateTool(tool: string): boolean {
  return tool === 'queryLibrary' || tool === 'describeMedia';
}

export function shouldStopAfterBrowseTool(
  toolId: string,
  response: AssistantChatResponse,
  userMessage: string,
): boolean {
  if (!isChainableIntermediateTool(toolId)) return false;
  if (toolId === 'queryLibrary' && (response.countOnly || (response.resultCount ?? 0) === 0)) {
    return true;
  }
  return !isMediaGenerationIntent(userMessage);
}

export function resolveReferencePhotoId(
  args: Record<string, unknown>,
  session?: AssistantSessionState,
  context?: { focusPhotoId?: string; selectedPhotoIds?: string[] },
): string {
  const explicit =
    typeof args.referencePhotoId === 'string' ? args.referencePhotoId.trim() : '';
  if (explicit) return explicit;

  const pick =
    typeof args.referencePick === 'string' ? args.referencePick.trim().toLowerCase() : '';
  const samples = session?.lastSamplePhotos ?? [];
  if (pick === 'first' || pick === '1') return samples[0]?.id ?? '';
  if (pick === 'last') return samples[samples.length - 1]?.id ?? '';

  if (context?.focusPhotoId) return context.focusPhotoId;
  if (context?.selectedPhotoIds?.length === 1) return context.selectedPhotoIds[0];

  return '';
}

export function formatAgentToolTrace(
  toolCall: ToolCall,
  response: AssistantChatResponse,
  extras?: { samplePhotos?: AgentSamplePhoto[] },
): string {
  const lines = [`Tool: ${toolCall.tool}`, `Result: ${response.reply}`];
  if (toolCall.tool === 'queryLibrary' && extras?.samplePhotos?.length) {
    lines.push('Matching photos:');
    for (const photo of extras.samplePhotos) {
      lines.push(`- ${photo.name} (id: ${photo.id})`);
    }
  }
  return lines.join('\n');
}

export function continuationUserMessage(userMessage?: string): string {
  const lines = [
    'Continue the user request.',
    'If generation is needed, call generateMedia with the appropriate kind.',
  ];
  if (userMessage && shouldChainImageToVideo(userMessage)) {
    lines.push('Chain image then video via generateMedia.');
  }
  return lines.join(' ');
}

export function appendAgentTrace(
  messages: AgentTextMessage[],
  toolCall: ToolCall,
  response: AssistantChatResponse,
  extras?: { samplePhotos?: AgentSamplePhoto[] },
): AgentTextMessage[] {
  return [
    ...messages,
    { role: 'assistant', content: formatAgentToolTrace(toolCall, response, extras) },
    { role: 'user', content: continuationUserMessage() },
  ];
}

export const MAX_AGENT_TOOL_STEPS = 1;
