import type { StatusPillVariant } from './AiCapabilityCard';
import type { AiCapabilityId } from '../../../../shared/aiCapabilities';
import { mergeAiCapabilities } from '../../../../shared/aiCapabilities';
import type { AiCapabilityStatusEntry, AiSettings } from '../../../../shared/types';
import { DEFAULT_AGENT_PROMPT, DEFAULT_AI_SETTINGS } from '../../../../shared/types';
import {
  AI_PROVIDER_PRESETS,
  DEFAULT_CAPTIONING_SETTINGS,
  remoteLlmPresetToProviderKind,
  type AiCaptioningSettings,
  type AiModality,
  type AiProviderConnection,
  connectionKindEnabled,
} from '../../../../shared/aiProviders';

export function getCaptioning(draft: AiSettings): AiCaptioningSettings {
  return draft.captioning ?? DEFAULT_CAPTIONING_SETTINGS;
}

function looksLikeVisionModel(name: string): boolean {
  return /vision|vl|llava|moondream|bakllava|qwen2\.5vl|qwen3-vl/i.test(name);
}

function resolveLegacyChatModel(draft: AiSettings): string | undefined {
  const raw = draft.remoteLlmAgentModel?.trim();
  if (!raw) return undefined;
  if (!looksLikeVisionModel(raw)) return raw;
  const kind = remoteLlmPresetToProviderKind(draft.remoteLlmPreset ?? 'openai');
  const presetId = kind === 'xai' ? 'xai' : kind;
  const preset = AI_PROVIDER_PRESETS.find((p) => p.id === presetId);
  return preset?.defaultModels.chat ?? raw;
}

function legacyChatProvider(draft: AiSettings): AiProviderConnection | null {
  const model = resolveLegacyChatModel(draft);
  if (!model) return null;
  const preset = draft.remoteLlmPreset ?? 'openai';
  return {
    kind: remoteLlmPresetToProviderKind(preset),
    baseUrl: draft.remoteLlmBaseUrl,
    model,
    useSharedApiKey: true,
  };
}

export function getModalityProvider(
  draft: AiSettings,
  modality: Exclude<AiModality, 'captioning'>,
): AiProviderConnection {
  const entry = draft.aiModalityProviders?.[modality]?.provider;
  if (entry && entry.kind !== 'none') {
    if (modality === 'chat' && !entry.model?.trim()) {
      const legacy = legacyChatProvider(draft);
      if (legacy) return { ...entry, model: legacy.model };
    }
    return entry;
  }
  if (modality === 'chat') {
    return legacyChatProvider(draft) ?? { kind: 'none' };
  }
  return { kind: 'none' };
}

export function statusPill(entry: AiCapabilityStatusEntry | undefined): {
  label: string;
  variant: StatusPillVariant;
} {
  if (!entry || !entry.enabled) return { label: '○ Off', variant: 'off' };
  if (entry.available) {
    const detail = entry.visionModel
      ? `${entry.visionModel} → ${entry.model ?? '…'}`
      : entry.model ?? 'Connected';
    return { label: `● ${detail}`, variant: 'ok' };
  }
  if (entry.provider === 'none') {
    return { label: '⚠ Needs setup', variant: 'warn' };
  }
  if (entry.error) {
    return {
      label: entry.error.length > 48 ? `✕ ${entry.error.slice(0, 45)}…` : `✕ ${entry.error}`,
      variant: 'err',
    };
  }
  return { label: '⚠ Needs setup', variant: 'warn' };
}

export function patchCapability(
  draft: AiSettings,
  id: AiCapabilityId,
  enabled: boolean,
): Partial<AiSettings> {
  const aiCapabilities = { ...mergeAiCapabilities(draft.aiCapabilities), [id]: enabled };
  const patch: Partial<AiSettings> = { aiCapabilities };

  if (id === 'visionCaptions' && !enabled) {
    patch.captioning = { ...getCaptioning(draft), provider: { kind: 'none' } };
  }
  if (id === 'libraryAssistantChat' && !enabled) {
    patch.aiModalityProviders = {
      ...draft.aiModalityProviders,
      chat: { provider: { kind: 'none' } },
    };
  }
  if (id === 'imageGeneration' && !enabled) {
    patch.aiModalityProviders = {
      ...draft.aiModalityProviders,
      imageGeneration: { provider: { kind: 'none' } },
    };
  }
  if (id === 'videoGeneration' && !enabled) {
    patch.aiModalityProviders = {
      ...draft.aiModalityProviders,
      videoGeneration: { provider: { kind: 'none' } },
    };
  }
  if (id === 'tts' && !enabled) {
    patch.aiModalityProviders = {
      ...draft.aiModalityProviders,
      tts: { provider: { kind: 'none' } },
    };
  }
  if (id === 'voiceRealtime' && !enabled) {
    patch.aiModalityProviders = {
      ...draft.aiModalityProviders,
      voiceRealtime: { provider: { kind: 'none' } },
    };
  }

  return patch;
}

export function copyConnectionFrom(
  draft: AiSettings,
  source: Exclude<AiModality, 'captioning'> | 'captioning',
): AiProviderConnection {
  if (source === 'captioning') {
    return { ...getCaptioning(draft).provider };
  }
  return { ...getModalityProvider(draft, source) };
}

export function providerLabel(kind: string): string {
  const map: Record<string, string> = {
    none: 'Off',
    ollama: 'Ollama',
    xai: 'Grok',
    openai: 'OpenAI',
    openrouter: 'OpenRouter',
    openai_compatible: 'OpenAI-compatible',
    custom: 'Custom',
  };
  return map[kind] ?? kind;
}

export function modalityEnabled(
  draft: AiSettings,
  id: AiCapabilityId,
  fallback: boolean,
): boolean {
  const caps = mergeAiCapabilities(draft.aiCapabilities);
  if (draft.aiCapabilities && id in draft.aiCapabilities) return caps[id];
  return fallback;
}

export function connectionConfigured(conn: AiProviderConnection | undefined): boolean {
  return connectionKindEnabled(conn);
}

function effectiveAgentPrompt(ai: AiSettings): string {
  return ai.agentPrompt?.trim() || DEFAULT_AGENT_PROMPT;
}

/** Unsaved draft fields that still need persisting (e.g. typed but not yet blurred). */
/** Compare persisted AI settings without draft-only or secret fields. */
export function normalizeAiSettingsForCompare(ai: AiSettings): AiSettings {
  const merged = { ...DEFAULT_AI_SETTINGS, ...ai };
  return {
    ...merged,
    remoteLlmApiKey: merged.remoteLlmApiKey?.trim() || undefined,
    openAiApiKey: undefined,
  };
}

export function aiSettingsContentEqual(a: AiSettings, b: AiSettings): boolean {
  return (
    JSON.stringify(normalizeAiSettingsForCompare(a)) ===
    JSON.stringify(normalizeAiSettingsForCompare(b))
  );
}

/** Stable key for capability / install status refresh (ignores object identity). */
export function aiSettingsStatusRefreshKey(draft: AiSettings): string {
  return JSON.stringify({
    faceTier: draft.faceTier,
    captioning: draft.captioning,
    aiModalityProviders: draft.aiModalityProviders,
    aiCapabilities: draft.aiCapabilities,
  });
}

export function pendingAiDraftPatch(saved: AiSettings, draft: AiSettings): Partial<AiSettings> {
  const patch: Partial<AiSettings> = {};

  if (JSON.stringify(draft.aiModalityProviders) !== JSON.stringify(saved.aiModalityProviders)) {
    patch.aiModalityProviders = {
      ...saved.aiModalityProviders,
      ...draft.aiModalityProviders,
    };
  }

  if (JSON.stringify(draft.captioning) !== JSON.stringify(saved.captioning)) {
    patch.captioning = draft.captioning;
  }

  if (effectiveAgentPrompt(draft) !== effectiveAgentPrompt(saved)) {
    patch.agentPrompt = draft.agentPrompt;
  }

  if (draft.remoteLlmApiKey !== saved.remoteLlmApiKey && draft.remoteLlmApiKey) {
    patch.remoteLlmApiKey = draft.remoteLlmApiKey;
  }

  if (draft.xaiTtsVoiceId !== saved.xaiTtsVoiceId) {
    patch.xaiTtsVoiceId = draft.xaiTtsVoiceId;
  }

  return patch;
}
