import type { AiSettings } from '../../../../src/shared/types';
import { toPipelineChatMessages } from '../../../../src/shared/embeddedLlm/messages';
import { parsePipelineGenerationOutput } from '../../../../src/shared/embeddedLlm/parseTemplateToolCalls';
import { modelIdFromProfileRef } from '../../../../src/shared/embeddedLlm/profiles';
import { resolveModalityConnection } from '../aiModalitySettings';
import type { OpenAiFunctionToolDef, AgentConversationMessage, AgentToolCall, AgentCompletionOutcome } from '../remoteLlmClient';
import type { OpenAiFunctionTool } from '../../../../src/shared/agentToolsRegistry';
import { isEmbeddedChatReady } from './download';
// './gemma' pulls @huggingface/transformers (and onnxruntime-node); import it
// lazily so it stays off the startup path and only loads for in-process inference.
import { resolveDesktopEmbeddedProfile } from './download';
import {
  completeEmbeddedGemmaInWorker,
  isEmbeddedLlmWorkerAvailable,
  loadEmbeddedGemmaInWorker,
} from './embeddedLlmWorkerRunner';

export async function checkEmbeddedChatStatus(
  isMobile = false,
  modelRef?: string,
): Promise<{
  available: boolean;
  model?: string;
  error?: string;
}> {
  const profile = isMobile
    ? resolveEmbeddedGemmaProfile(true)
    : resolveDesktopEmbeddedProfile(modelRef);

  if (!isEmbeddedChatReady(isMobile, modelRef)) {
    return {
      available: false,
      model: profile.label,
      error: 'Gemma model is not downloaded. Download it in Settings → AI → Library Assistant.',
    };
  }

  try {
    if (isEmbeddedLlmWorkerAvailable()) {
      await loadEmbeddedGemmaInWorker(profile);
    } else {
      const { ensureEmbeddedGenerator } = await import('./gemma');
      await ensureEmbeddedGenerator(profile);
    }
    return { available: true, model: profile.label };
  } catch (err) {
    return {
      available: false,
      model: profile.label,
      error: err instanceof Error ? err.message : 'Failed to load Gemma model',
    };
  }
}

export async function completeEmbeddedAgentWithTools(
  messages: AgentConversationMessage[],
  tools: OpenAiFunctionTool[] | OpenAiFunctionToolDef[],
  settings: AiSettings,
  options?: { isMobile?: boolean },
): Promise<AgentCompletionOutcome> {
  const conn = resolveModalityConnection(settings, 'chat');
  const isMobile = options?.isMobile ?? false;
  const profile = isMobile
    ? (await import('../../../../src/shared/embeddedLlm/profiles')).resolveEmbeddedGemmaProfile(true)
    : resolveDesktopEmbeddedProfile(conn.model);
  const modelId = modelIdFromProfileRef(conn.model, isMobile);
  const maxTokens =
    tools.length > 0 ? profile.maxNewTokensToolCall : profile.maxNewTokensReply;

  if (!isEmbeddedChatReady(isMobile, conn.model)) {
    return {
      ok: false,
      error: 'Gemma model is not downloaded. Open Settings → AI and download the on-device chat model.',
    };
  }

  try {
    if (isEmbeddedLlmWorkerAvailable()) {
      return completeEmbeddedGemmaInWorker(
        { ...profile, modelId },
        messages,
        tools,
        { maxNewTokens: maxTokens },
      );
    }

    const { ensureEmbeddedGenerator } = await import('./gemma');
    const generator = await ensureEmbeddedGenerator({ ...profile, modelId });
    const pipelineMessages = toPipelineChatMessages(messages);

    const output = await generator(pipelineMessages as Parameters<typeof generator>[0], {
      tools,
      max_new_tokens: maxTokens,
      do_sample: false,
    });

    const parsed = parsePipelineGenerationOutput(output);
    const toolCalls: AgentToolCall[] = parsed.toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function',
      function: {
        name: tc.function.name,
        arguments: tc.function.arguments,
      },
    }));

    return {
      ok: true,
      content: parsed.content,
      toolCalls,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    console.warn('[embedded] generation failed:', err);
    return { ok: false, error: `On-device Gemma failed: ${message}` };
  }
}
