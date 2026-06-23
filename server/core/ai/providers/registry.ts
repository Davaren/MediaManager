import type { AiSettings } from '../../../../src/shared/types';
import { isAiCapabilityEnabled, isLibraryAssistantSearchEnabled } from '../../../../src/shared/aiCapabilities';
import { connectionKindEnabled, isEmbeddedChatProvider } from '../../../../src/shared/aiProviders';
import {
  aiSettingsForProviderCall,
  resolveCaptioningConnection,
  resolveModalityConnection,
} from '../aiModalitySettings';
import {
  type ChatProviderStatusOptions,
  type ChatProviderStatusResult,
  clearInflightChatProviderStatus,
  getCachedChatProviderStatus,
  getInflightChatProviderStatus,
  setCachedChatProviderStatus,
  setInflightChatProviderStatus,
} from '../chatProviderStatusCache';
import {
  checkAgentFunctionCallingStatus,
  checkAgentLlmStatus,
  checkCaptionLlmStatus,
  completeAgentText,
  completeAgentWithTools,
  describePhotoWithRemoteLlmFromBase64,
  type AgentTextMessage,
  type AgentConversationMessage,
  type OpenAiFunctionToolDef,
  type CaptionOptions,
  type AgentCompletionOutcome,
} from '../remoteLlmClient';
import { checkEmbeddedChatStatus, completeEmbeddedAgentWithTools } from '../embeddedLlm/complete';
import { generateXaiImage, generateXaiVideo, synthesizeXaiSpeech, createXaiVoiceSession } from './xaiClient';

export type { ChatProviderStatusOptions };

export async function completeChatText(
  messages: AgentTextMessage[],
  settings: AiSettings,
): Promise<string | null> {
  if (!isAiCapabilityEnabled(settings, 'libraryAssistantChat')) return null;
  const conn = resolveModalityConnection(settings, 'chat');
  if (!connectionKindEnabled(conn)) return null;
  if (isEmbeddedChatProvider(settings)) {
    const outcome = await completeEmbeddedAgentWithTools(messages, [], settings);
    if (!outcome.ok) return null;
    return outcome.content?.trim() ?? null;
  }
  const ai = aiSettingsForProviderCall(settings, 'chat');
  return completeAgentText(messages, ai, { resolved: true });
}

export async function describePhotoWithCaptioningProvider(
  base64: string,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  if (!isAiCapabilityEnabled(settings, 'visionCaptions')) return null;
  const conn = resolveCaptioningConnection(settings);
  if (!connectionKindEnabled(conn)) return null;
  const ai = aiSettingsForProviderCall(settings, 'captioning');
  return describePhotoWithRemoteLlmFromBase64(base64, ai, options);
}

export async function checkCaptioningProviderStatus(settings: AiSettings) {
  if (!isAiCapabilityEnabled(settings, 'visionCaptions')) {
    return { available: false, error: 'Captions are disabled' };
  }
  const conn = resolveCaptioningConnection(settings);
  if (!connectionKindEnabled(conn)) {
    return { available: false, error: 'Caption provider is not configured' };
  }
  return checkCaptionLlmStatus(aiSettingsForProviderCall(settings, 'captioning'), { resolved: true });
}

export async function completeChatWithTools(
  messages: AgentConversationMessage[],
  tools: OpenAiFunctionToolDef[],
  settings: AiSettings,
  options?: { isMobile?: boolean },
): Promise<AgentCompletionOutcome> {
  if (isEmbeddedChatProvider(settings)) {
    return completeEmbeddedAgentWithTools(messages, tools, settings, options);
  }
  const chatAi = aiSettingsForProviderCall(settings, 'chat');
  return completeAgentWithTools(messages, tools, chatAi, { resolved: true });
}

async function resolveChatProviderStatus(
  settings: AiSettings,
  options: ChatProviderStatusOptions = {},
): Promise<ChatProviderStatusResult> {
  const probeFunctionCalling = options.probeFunctionCalling !== false;
  const localSearchAvailable = isLibraryAssistantSearchEnabled(settings);

  if (!isAiCapabilityEnabled(settings, 'libraryAssistantChat')) {
    return {
      provider: 'none',
      available: localSearchAvailable,
      localSearchAvailable,
      llmAvailable: false,
      error: localSearchAvailable ? undefined : 'Assistant is disabled',
    };
  }
  const conn = resolveModalityConnection(settings, 'chat');
  if (!connectionKindEnabled(conn)) {
    return {
      provider: 'remote',
      available: localSearchAvailable,
      localSearchAvailable,
      llmAvailable: false,
      error: 'Chat provider is not configured',
    };
  }

  if (conn.kind === 'embedded') {
    const chatModel = settings.aiModalityProviders?.chat?.provider?.model;
    const status = await checkEmbeddedChatStatus(false, chatModel);
    return {
      provider: 'embedded',
      available: localSearchAvailable || status.available,
      localSearchAvailable,
      llmAvailable: status.available,
      model: status.model,
      error: status.error,
    };
  }

  const chatAi = aiSettingsForProviderCall(settings, 'chat');
  const base = await checkAgentLlmStatus(chatAi, { resolved: true });
  if (!base.available) {
    return {
      provider: 'remote',
      available: localSearchAvailable,
      localSearchAvailable,
      llmAvailable: false,
      model: base.model,
      error: base.error,
    };
  }

  if (!probeFunctionCalling) {
    return {
      provider: 'remote',
      available: localSearchAvailable || base.available,
      localSearchAvailable,
      llmAvailable: base.available,
      model: base.model,
    };
  }

  const fc = await checkAgentFunctionCallingStatus(chatAi, { resolved: true });
  if (!fc.available) {
    return {
      provider: 'remote',
      available: localSearchAvailable,
      localSearchAvailable,
      llmAvailable: false,
      model: fc.model ?? base.model,
      error: fc.error ?? 'Function calling is not available for this model',
    };
  }
  return {
    provider: 'remote',
    available: localSearchAvailable || true,
    localSearchAvailable,
    llmAvailable: true,
    model: fc.model ?? base.model,
  };
}

export async function checkChatProviderStatus(
  settings: AiSettings,
  options: ChatProviderStatusOptions = {},
): Promise<ChatProviderStatusResult> {
  const cached = getCachedChatProviderStatus(settings, options);
  if (cached) return cached;

  const inflight = getInflightChatProviderStatus(settings, options);
  if (inflight) return inflight;

  const promise = resolveChatProviderStatus(settings, options)
    .then((result) => {
      setCachedChatProviderStatus(settings, options, result);
      clearInflightChatProviderStatus(settings, options);
      return result;
    })
    .catch((err) => {
      clearInflightChatProviderStatus(settings, options);
      throw err;
    });
  setInflightChatProviderStatus(settings, options, promise);
  return promise;
}

export {
  completeAgentWithTools,
  checkAgentFunctionCallingStatus,
  type AgentConversationMessage,
  type OpenAiFunctionToolDef,
};

export async function generateImageWithProvider(
  prompt: string,
  settings: AiSettings,
  options?: { referenceBase64?: string },
): Promise<{ url: string } | null> {
  if (!isAiCapabilityEnabled(settings, 'imageGeneration')) return null;
  const conn = resolveModalityConnection(settings, 'imageGeneration');
  if (!connectionKindEnabled(conn)) return null;
  const ai = aiSettingsForProviderCall(settings, 'imageGeneration');

  if (conn.kind === 'xai' || ai.remoteLlmPreset === 'grok') {
    return generateXaiImage(prompt, conn, ai, options);
  }

  if (conn.kind === 'openai' || conn.kind === 'openai_compatible' || ai.remoteLlmPreset === 'openai') {
    const { generateOpenAiCompatibleImage } = await import('./openaiImage');
    return generateOpenAiCompatibleImage(prompt, conn, ai);
  }

  if (conn.kind === 'comfyui') {
    const { generateComfyuiImage } = await import('./comfyui/client');
    return generateComfyuiImage(prompt, conn, ai, options);
  }

  return null;
}

export async function generateVideoWithProvider(
  prompt: string,
  settings: AiSettings,
  options?: { referenceBase64?: string },
): Promise<{ url: string } | null> {
  if (!isAiCapabilityEnabled(settings, 'videoGeneration')) return null;
  const conn = resolveModalityConnection(settings, 'videoGeneration');
  if (!connectionKindEnabled(conn)) return null;
  const ai = aiSettingsForProviderCall(settings, 'videoGeneration');

  if (conn.kind === 'xai' || ai.remoteLlmPreset === 'grok') {
    return generateXaiVideo(prompt, conn, ai, options);
  }

  if (conn.kind === 'comfyui') {
    const { generateComfyuiVideo } = await import('./comfyui/client');
    return generateComfyuiVideo(prompt, conn, ai, options);
  }

  return null;
}

export async function synthesizeTts(text: string, settings: AiSettings): Promise<Buffer | null> {
  if (!isAiCapabilityEnabled(settings, 'tts')) return null;
  const conn = resolveModalityConnection(settings, 'tts');
  if (!connectionKindEnabled(conn)) return null;
  if (conn.kind === 'xai' || settings.remoteLlmPreset === 'grok') {
    return synthesizeXaiSpeech(text, conn, settings);
  }
  return null;
}

export async function createVoiceRealtimeSession(
  settings: AiSettings,
  sessionConfig: import('../../../../src/shared/types').XaiVoiceSessionConfig,
) {
  if (!isAiCapabilityEnabled(settings, 'voiceRealtime')) {
    throw new Error('Voice mode is disabled in Settings → AI');
  }
  const conn = resolveModalityConnection(settings, 'voiceRealtime');
  if (!connectionKindEnabled(conn)) {
    throw new Error('Voice provider is not configured');
  }
  return createXaiVoiceSession(conn, settings, sessionConfig);
}
