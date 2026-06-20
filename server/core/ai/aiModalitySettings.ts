import type {
  AiCaptioningSettings,
  AiModality,
  AiModalityConfig,
  AiProviderConnection,
  AiProviderKind,
} from '../../../src/shared/aiProviders';
import {
  connectionKindEnabled,
  defaultConnectionForPreset,
  isEmbeddedChatProvider,
  presetForKind,
  providerKindToRemoteLlmPreset,
  remoteLlmPresetToProviderKind,
  sanitizeRemoteChatModel,
} from '../../../src/shared/aiProviders';
import type { AiSettings, RemoteLlmPreset } from '../../../src/shared/types';
import { DEFAULT_CAPTION_PROMPT, REMOTE_LLM_PRESETS } from '../../../src/shared/types';
import { deriveCapabilitiesFromLegacy, mergeAiCapabilities } from '../../../src/shared/aiCapabilities';
import {
  looksLikeVisionModel,
  normalizeXaiAgentModel,
  toOpenAiCompatibleBaseUrl,
} from './aiSettingsMigration';

/** Vision/caption slugs stored in remoteLlmAgentModel are migrated to the preset chat default. */
function resolveLegacyChatModel(merged: AiSettings): string | undefined {
  const raw = merged.remoteLlmAgentModel?.trim();
  if (!raw) return undefined;
  if (!looksLikeVisionModel(raw)) return raw;
  const presetId = merged.remoteLlmPreset ?? 'openai';
  const providerKind = remoteLlmPresetToProviderKind(presetId);
  const presetKey = providerKind === 'xai' ? 'xai' : providerKind;
  return defaultConnectionForPreset(presetKey, 'chat').model ?? raw;
}

/** Grok models on Ollama are a misconfiguration — route chat to xAI but keep the model slug. */
function normalizeGrokChatConnection(conn: AiProviderConnection): AiProviderConnection {
  const model = conn.model?.trim();
  if (!model || !/^grok/i.test(model) || conn.kind !== 'ollama') {
    return conn;
  }

  const xai = defaultConnectionForPreset('xai', 'chat');
  return {
    ...xai,
    ...conn,
    kind: 'xai',
    baseUrl: conn.baseUrl?.includes('api.x.ai') ? conn.baseUrl : xai.baseUrl,
    model: normalizeXaiAgentModel(model),
  };
}

export function buildLegacyConnectionFromFlat(ai: AiSettings): AiProviderConnection {
  const kind = remoteLlmPresetToProviderKind(ai.remoteLlmPreset ?? 'openai');
  const preset = REMOTE_LLM_PRESETS.find((p) => p.id === ai.remoteLlmPreset);
  return {
    kind,
    baseUrl: ai.remoteLlmBaseUrl,
    apiKey: ai.remoteLlmApiKey,
    model: ai.remoteLlmCaptionModel || ai.remoteLlmModel,
    visionModel: ai.remoteLlmVisionModel,
    extraHeaders: preset?.extraHeaders ?? ai.remoteLlmExtraHeaders,
    useSharedApiKey: true,
  };
}

export function migrateCaptioningSettings(raw: Partial<AiSettings> | undefined, merged: AiSettings): AiCaptioningSettings {
  if (raw?.captioning) {
    const prior = merged.captioning ?? migrateCaptioningSettings(undefined, merged);
    return {
      captionPrompt: raw.captioning.captionPrompt ?? prior.captionPrompt ?? merged.captionPrompt,
      useForNsfwVisionFallback:
        raw.captioning.useForNsfwVisionFallback ?? prior.useForNsfwVisionFallback ?? true,
      provider: raw.captioning.provider
        ? { ...prior.provider, ...raw.captioning.provider }
        : prior.provider,
    };
  }

  if (merged.captionProvider === 'none') {
    return {
      provider: { kind: 'none' },
      captionPrompt: merged.captionPrompt,
      useForNsfwVisionFallback: true,
    };
  }

  const conn = buildLegacyConnectionFromFlat(merged);
  conn.model = merged.remoteLlmCaptionModel || merged.remoteLlmModel;
  if (merged.remoteLlmPreset === 'ollama') {
    conn.visionModel = merged.remoteLlmVisionModel;
  }

  return {
    provider: conn,
    captionPrompt: merged.captionPrompt,
    useForNsfwVisionFallback: true,
  };
}

function mergeModalityProvider(
  key: string,
  prior: AiProviderConnection | undefined,
  incoming: AiProviderConnection,
  merged: AiSettings,
): AiProviderConnection {
  const combined: AiProviderConnection = { ...prior, ...incoming };
  if (key === 'chat') {
    const model =
      incoming.model?.trim() ||
      prior?.model?.trim() ||
      resolveLegacyChatModel(merged) ||
      undefined;
    if (model) combined.model = model;
    if (combined.kind !== 'embedded') {
      combined.model = sanitizeRemoteChatModel(combined.kind, combined.model);
    }
  }
  return key === 'chat' ? normalizeGrokChatConnection(combined) : combined;
}

function restoreChatFromLegacy(
  providers: NonNullable<AiSettings['aiModalityProviders']>,
  merged: AiSettings,
): void {
  const chat = providers.chat?.provider;
  const hasLegacyChat =
    merged.agentProvider === 'remote' || Boolean(merged.remoteLlmAgentModel?.trim());
  if (!hasLegacyChat || (chat && chat.kind !== 'none')) return;
  const legacy = migrateModalityProviders(undefined, { ...merged, agentProvider: 'remote' });
  if (legacy.chat) providers.chat = legacy.chat;
}

export function migrateModalityProviders(
  raw: Partial<AiSettings> | undefined,
  merged: AiSettings,
): NonNullable<AiSettings['aiModalityProviders']> {
  if (raw?.aiModalityProviders) {
    const seeded = migrateModalityProviders(undefined, merged);
    const providers = {
      ...seeded,
      ...merged.aiModalityProviders,
      ...Object.fromEntries(
        Object.entries(raw.aiModalityProviders).map(([key, value]) => {
          if (!value?.provider) return [key, value];
          const prior =
            merged.aiModalityProviders?.[key as keyof typeof merged.aiModalityProviders]?.provider ??
            seeded[key as keyof typeof seeded]?.provider;
          const provider = mergeModalityProvider(key, prior, value.provider, merged);
          return [key, { provider }];
        }),
      ),
    } as NonNullable<AiSettings['aiModalityProviders']>;
    restoreChatFromLegacy(providers, merged);
    return providers;
  }

  const legacyConn = buildLegacyConnectionFromFlat(merged);
  const legacyChatModel = resolveLegacyChatModel(merged) || legacyConn.model;
  const chatConn = normalizeGrokChatConnection({
    ...legacyConn,
    model: sanitizeRemoteChatModel(legacyConn.kind, legacyChatModel),
  });

  const preset = merged.remoteLlmPreset ?? 'openai';
  const xaiDefaults: Partial<NonNullable<AiSettings['aiModalityProviders']>> =
    preset === 'grok'
      ? {
          imageGeneration: {
            provider: defaultConnectionForPreset('xai', 'imageGeneration'),
          },
          videoGeneration: {
            provider: defaultConnectionForPreset('xai', 'videoGeneration'),
          },
          tts: {
            provider: {
              kind: 'xai',
              baseUrl: 'https://api.x.ai/v1',
              model: 'eve',
              useSharedApiKey: true,
            },
          },
          voiceRealtime: {
            provider: defaultConnectionForPreset('xai', 'voiceRealtime'),
          },
        }
      : {};

  const hadRemoteChat =
    merged.agentProvider === 'remote' || Boolean(merged.remoteLlmAgentModel?.trim());
  const defaultEmbeddedChat = defaultConnectionForPreset('embedded', 'chat');

  const providers: NonNullable<AiSettings['aiModalityProviders']> = {
    chat: hadRemoteChat
      ? { provider: chatConn }
      : mergeAiCapabilities(merged.aiCapabilities).libraryAssistantChat
        ? { provider: defaultEmbeddedChat }
        : { provider: { kind: 'none' } },
    imageGeneration: { provider: { kind: 'none' } },
    videoGeneration: { provider: { kind: 'none' } },
    tts: { provider: { kind: 'none' } },
    voiceRealtime: { provider: { kind: 'none' } },
    ...xaiDefaults,
  };

  if (preset === 'grok' && merged.remoteLlmApiKey) {
    for (const key of ['imageGeneration', 'videoGeneration', 'tts', 'voiceRealtime'] as const) {
      const entry = providers[key];
      if (entry?.provider) {
        entry.provider.apiKey = merged.remoteLlmApiKey;
        entry.provider.useSharedApiKey = true;
      }
    }
  }

  return providers;
}

export function migrateAiCapabilities(raw: Partial<AiSettings> | undefined, merged: AiSettings) {
  if (raw?.aiCapabilities) {
    return mergeAiCapabilities(raw.aiCapabilities);
  }
  return mergeAiCapabilities(deriveCapabilitiesFromLegacy(merged));
}

export function syncFlatSettingsFromModalities(merged: AiSettings): void {
  const caps = mergeAiCapabilities(merged.aiCapabilities);
  merged.aiCapabilities = caps;

  if (merged.captioning) {
    merged.captionPrompt = merged.captioning.captionPrompt ?? merged.captionPrompt;
    const cp = merged.captioning.provider;
    if (connectionKindEnabled(cp)) {
      merged.captionProvider = 'remote';
      const preset = providerKindToRemoteLlmPreset(cp.kind);
      merged.remoteLlmPreset = preset;
      if (cp.baseUrl) merged.remoteLlmBaseUrl = cp.baseUrl;
      if (cp.model) merged.remoteLlmCaptionModel = cp.model;
      if (cp.visionModel) merged.remoteLlmVisionModel = cp.visionModel;
      if (cp.extraHeaders) merged.remoteLlmExtraHeaders = cp.extraHeaders;
    } else if (!caps.visionCaptions) {
      merged.captionProvider = 'none';
    }
  }

  const chat = merged.aiModalityProviders?.chat?.provider;
  const captionConn = merged.captioning?.provider;
  const splitProviders =
    connectionKindEnabled(chat) &&
    connectionKindEnabled(captionConn) &&
    captionConn?.kind !== chat?.kind;
  if (chat) {
    if (connectionKindEnabled(chat)) {
      if (chat.kind === 'embedded') {
        merged.agentProvider = 'embedded';
        if (chat.model) merged.remoteLlmAgentModel = chat.model;
      } else {
        merged.agentProvider = 'remote';
        const wireModel = sanitizeRemoteChatModel(chat.kind, chat.model);
        if (wireModel) merged.remoteLlmAgentModel = wireModel;
      }
      if (!connectionKindEnabled(captionConn) || splitProviders) {
        merged.remoteLlmBaseUrl = resolveProviderBaseUrl(chat, merged.remoteLlmBaseUrl);
      }
      if (chat.kind !== 'none') {
        merged.remoteLlmPreset = providerKindToRemoteLlmPreset(chat.kind);
      }
    } else if (!caps.libraryAssistantChat) {
      merged.agentProvider = 'none';
    }
  }

  merged.captionProvider = caps.visionCaptions ? 'remote' : 'none';
  if (caps.libraryAssistantChat) {
    if (chat?.kind === 'embedded') merged.agentProvider = 'embedded';
    else merged.agentProvider = 'remote';
  } else {
    merged.agentProvider = 'none';
  }
  merged.nsfwCheckEnabled = caps.nsfwClassification;
  merged.faceAutoAssignEnabled = caps.faceAutoAssign;
  merged.facePlaceholderAutoCreate = caps.facePlaceholderCreate;
  merged.analysisSteps = {
    faceDetection: caps.faceDetection,
    faceEmbeddings: caps.faceEmbeddings,
    sceneTags: caps.sceneClassification,
    captions: caps.visionCaptions,
  };

  merged.remoteLlmModel = merged.remoteLlmCaptionModel;

  if (merged.remoteLlmPreset === 'ollama' && merged.remoteLlmBaseUrl) {
    merged.remoteLlmBaseUrl = toOpenAiCompatibleBaseUrl(merged.remoteLlmBaseUrl);
  }
}

export function resolveModalityConnection(
  settings: AiSettings,
  modality: Exclude<AiModality, 'captioning'>,
): AiProviderConnection {
  const entry = settings.aiModalityProviders?.[modality];
  const conn = entry?.provider ?? { kind: 'none' as AiProviderKind };
  if (conn.useSharedApiKey !== false && !conn.apiKey && settings.remoteLlmApiKey) {
    return { ...conn, apiKey: settings.remoteLlmApiKey };
  }
  return conn;
}

export function resolveCaptioningConnection(settings: AiSettings): AiProviderConnection {
  const conn = settings.captioning?.provider ?? { kind: 'none' };
  if (conn.useSharedApiKey !== false && !conn.apiKey && settings.remoteLlmApiKey) {
    return { ...conn, apiKey: settings.remoteLlmApiKey };
  }
  return conn;
}

export function resolveProviderBaseUrl(
  conn: AiProviderConnection,
  fallback?: string,
): string {
  const explicit = conn.baseUrl?.trim();
  if (explicit) return explicit;
  return presetForKind(conn.kind)?.defaultBaseUrl?.trim() ?? fallback?.trim() ?? '';
}

export function aiSettingsForProviderCall(settings: AiSettings, modality: AiModality): AiSettings {
  const conn =
    modality === 'captioning'
      ? resolveCaptioningConnection(settings)
      : resolveModalityConnection(settings, modality);

  if (!connectionKindEnabled(conn)) {
    return { ...settings, captionProvider: 'none', agentProvider: 'none' };
  }

  const preset = providerKindToRemoteLlmPreset(conn.kind);
  const captionPrompt =
    modality === 'captioning'
      ? settings.captioning?.captionPrompt ?? settings.captionPrompt
      : settings.captionPrompt;

  const patch: Partial<AiSettings> = {
    remoteLlmPreset: preset,
    remoteLlmBaseUrl: resolveProviderBaseUrl(conn, settings.remoteLlmBaseUrl),
    remoteLlmApiKey: conn.apiKey ?? settings.remoteLlmApiKey,
    remoteLlmExtraHeaders: conn.extraHeaders ?? settings.remoteLlmExtraHeaders,
    captionPrompt,
  };

  if (modality === 'captioning') {
    patch.captionProvider = 'remote';
    patch.remoteLlmCaptionModel = conn.model ?? settings.remoteLlmCaptionModel;
    patch.remoteLlmVisionModel = conn.visionModel ?? settings.remoteLlmVisionModel;
  } else if (modality === 'chat') {
    if (conn.kind === 'embedded') {
      patch.agentProvider = 'embedded';
      patch.remoteLlmAgentModel = conn.model ?? settings.remoteLlmAgentModel;
    } else {
      patch.agentProvider = 'remote';
      patch.remoteLlmAgentModel =
        sanitizeRemoteChatModel(conn.kind, conn.model ?? settings.remoteLlmAgentModel) ??
        settings.remoteLlmAgentModel;
    }
  }

  return { ...settings, ...patch };
}

export function presetFromConnection(conn: AiProviderConnection): RemoteLlmPreset {
  return providerKindToRemoteLlmPreset(conn.kind);
}
