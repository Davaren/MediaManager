import type { AiCapabilityStatus, AiSettings } from '../../../src/shared/types';
import type { AiCapabilityId } from '../../../src/shared/aiCapabilities';
import { isAiCapabilityEnabled, isLibraryAssistantSearchEnabled, mergeAiCapabilities } from '../../../src/shared/aiCapabilities';
import { connectionKindEnabled } from '../../../src/shared/aiProviders';
import { normalizeAiSettings } from './aiSettingsMigration';
import {
  resolveCaptioningConnection,
  resolveModalityConnection,
} from './aiModalitySettings';
import { checkCaptioningProviderStatus, checkChatProviderStatus, type ChatProviderStatusOptions } from './providers/registry';
import { checkComfyuiHealth } from './providers/comfyui/health';

function entry(
  enabled: boolean,
  provider: import('../../../src/shared/aiProviders').AiProviderKind,
  available: boolean,
  model?: string,
  visionModel?: string,
  error?: string,
) {
  return { enabled, provider, available, model, visionModel, error };
}

export async function buildAiCapabilityStatus(
  settings: AiSettings,
  options: ChatProviderStatusOptions = {},
): Promise<AiCapabilityStatus> {
  const ai = normalizeAiSettings(settings);
  const caps = mergeAiCapabilities(ai.aiCapabilities);
  const status: AiCapabilityStatus = {};

  const captionConn = resolveCaptioningConnection(ai);
  const captionStatus = caps.visionCaptions
    ? await checkCaptioningProviderStatus(ai)
    : { available: false, error: 'Disabled' };

  status.visionCaptions = entry(
    caps.visionCaptions,
    captionConn.kind,
    captionStatus.available,
    captionStatus.captionModel ?? captionStatus.model,
    captionStatus.visionModel,
    captionStatus.error,
  );

  status.libraryAssistantSearch = entry(
    isLibraryAssistantSearchEnabled(ai),
    'none',
    isLibraryAssistantSearchEnabled(ai),
  );

  const chatConn = resolveModalityConnection(ai, 'chat');
  const chatStatus = caps.libraryAssistantChat
    ? await checkChatProviderStatus(ai, options)
    : { available: false, llmAvailable: false, error: 'Disabled' };

  status.libraryAssistantChat = entry(
    caps.libraryAssistantChat,
    chatConn.kind,
    'llmAvailable' in chatStatus ? Boolean(chatStatus.llmAvailable) : chatStatus.available,
    'model' in chatStatus ? chatStatus.model : undefined,
    undefined,
    chatStatus.error,
  );

  for (const id of [
    'faceDetection',
    'faceEmbeddings',
    'sceneClassification',
    'nsfwClassification',
    'faceAutoAssign',
    'facePlaceholderCreate',
  ] as AiCapabilityId[]) {
    status[id] = entry(isAiCapabilityEnabled(ai, id), 'none', isAiCapabilityEnabled(ai, id));
  }

  for (const [id, modality] of [
    ['imageGeneration', 'imageGeneration'],
    ['videoGeneration', 'videoGeneration'],
    ['tts', 'tts'],
    ['voiceRealtime', 'voiceRealtime'],
  ] as const) {
    const conn = resolveModalityConnection(ai, modality);
    const enabled = isAiCapabilityEnabled(ai, id);
    let available = enabled && connectionKindEnabled(conn);
    let error: string | undefined =
      enabled && !connectionKindEnabled(conn) ? 'Provider not configured' : undefined;

    if (enabled && conn.kind === 'comfyui') {
      const health = await checkComfyuiHealth(conn.baseUrl ?? 'http://127.0.0.1:8188');
      available = health.available;
      error = health.error;
    }

    status[id] = entry(enabled, conn.kind, available, conn.model, undefined, error);
  }

  return status;
}
