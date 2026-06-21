import * as fs from 'fs';
import type { AiSettings, RemoteLlmPreset } from '../../../src/shared/types';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  DEFAULT_AI_SETTINGS,
  DEFAULT_AGENT_PROMPT,
  DEFAULT_CAPTION_PROMPT,
  FACE_API_EMBEDDING_VERSION,
  presetCaptionModel,
  REMOTE_LLM_PRESETS,
  stripCaptionOutputFormatSuffix,
} from '../../../src/shared/types';
import { mergeAgentEnabledTools } from '../../../src/shared/agentTools';
import {
  migrateAiCapabilities,
  migrateCaptioningSettings,
  migrateModalityProviders,
  syncFlatSettingsFromModalities,
} from './aiModalitySettings';
import { detectLikenessPreset } from '../../../src/shared/likenessPresets';
import { detectAutoAssignPreset } from '../../../src/shared/autoAssignPresets';
import { isAuraFaceModelPresent, AURAFACE_MODELS } from './auraFaceDownload';
import { modelsDir } from '../paths';

export function getExpectedEmbeddingVersion(ai: AiSettings): number {
  if (ai.faceTier === 'cloud') return CLOUD_FACE_EMBEDDING_VERSION;
  if (ai.faceTier === 'essential') return FACE_API_EMBEDDING_VERSION;
  return AURAFACE_EMBEDDING_VERSION;
}

function toOpenAiCompatibleBaseUrl(url: string): string {
  const trimmed = url.replace(/\/$/, '');
  if (trimmed.endsWith('/v1')) return trimmed;
  return `${trimmed}/v1`;
}

export { toOpenAiCompatibleBaseUrl };

function migrateCaptionProvider(raw: Partial<AiSettings> | undefined): AiSettings['captionProvider'] {
  const rawProvider = raw?.captionProvider as string | undefined;
  if (rawProvider === 'ollama' || rawProvider === 'openai-compatible') return 'remote';
  if (raw?.captionProvider) return raw.captionProvider;
  if (raw?.useOllamaWhenAvailable === true) return 'remote';
  return DEFAULT_AI_SETTINGS.captionProvider;
}

function migrateAgentProvider(raw: Partial<AiSettings> | undefined): AiSettings['agentProvider'] {
  if (raw?.agentProvider) return raw.agentProvider;
  if (raw?.remoteLlmAgentModel?.trim()) return 'remote';
  return DEFAULT_AI_SETTINGS.agentProvider;
}

function migrateRemoteLlmPreset(
  raw: Partial<AiSettings> | undefined,
  captionProvider: AiSettings['captionProvider'],
): RemoteLlmPreset {
  if (raw?.remoteLlmPreset) return raw.remoteLlmPreset;
  const rawProvider = raw?.captionProvider as string | undefined;
  if (rawProvider === 'ollama' || raw?.useOllamaWhenAvailable) return 'ollama';
  if (raw?.openAiCompatiblePreset) return raw.openAiCompatiblePreset;
  if (captionProvider === 'remote' && raw?.ollamaBaseUrl && !raw?.openAiBaseUrl) return 'ollama';
  return DEFAULT_AI_SETTINGS.remoteLlmPreset ?? 'openai';
}

function migrateRemoteLlmBaseUrl(
  raw: Partial<AiSettings> | undefined,
  preset: RemoteLlmPreset,
): string {
  if (raw?.remoteLlmBaseUrl) return raw.remoteLlmBaseUrl;

  const rawProvider = raw?.captionProvider as string | undefined;
  if (raw?.openAiBaseUrl) return raw.openAiBaseUrl;
  if (raw?.ollamaBaseUrl && (rawProvider === 'ollama' || preset === 'ollama')) {
    return toOpenAiCompatibleBaseUrl(raw.ollamaBaseUrl);
  }

  const presetConfig = REMOTE_LLM_PRESETS.find((p) => p.id === preset);
  if (presetConfig?.baseUrl) return presetConfig.baseUrl;
  return DEFAULT_AI_SETTINGS.remoteLlmBaseUrl;
}

function migrateRemoteLlmCaptionModel(
  raw: Partial<AiSettings> | undefined,
  preset: RemoteLlmPreset,
): string {
  if (raw?.remoteLlmCaptionModel) return raw.remoteLlmCaptionModel;
  if (raw?.remoteLlmModel) return raw.remoteLlmModel;

  const rawProvider = raw?.captionProvider as string | undefined;
  if (raw?.openAiModel) return raw.openAiModel;
  if (raw?.ollamaModel && preset === 'ollama' && !looksLikeVisionModel(raw.ollamaModel)) {
    return raw.ollamaModel;
  }

  const presetConfig = REMOTE_LLM_PRESETS.find((p) => p.id === preset);
  if (presetConfig) return presetCaptionModel(presetConfig);
  return DEFAULT_AI_SETTINGS.remoteLlmCaptionModel;
}

function migrateRemoteLlmVisionModel(
  raw: Partial<AiSettings> | undefined,
  preset: RemoteLlmPreset,
): string | undefined {
  if (preset !== 'ollama') return undefined;
  if (raw?.remoteLlmVisionModel) return raw.remoteLlmVisionModel;

  const rawProvider = raw?.captionProvider as string | undefined;
  if (raw?.remoteLlmModel && looksLikeVisionModel(raw.remoteLlmModel)) return raw.remoteLlmModel;
  if (raw?.remoteLlmCaptionModel && looksLikeVisionModel(raw.remoteLlmCaptionModel)) {
    return raw.remoteLlmCaptionModel;
  }
  if (raw?.ollamaModel && looksLikeVisionModel(raw.ollamaModel)) return raw.ollamaModel;
  if (rawProvider === 'ollama' && raw?.ollamaModel) return raw.ollamaModel;

  const presetConfig = REMOTE_LLM_PRESETS.find((p) => p.id === preset);
  return presetConfig?.defaultVisionModel ?? 'llava';
}

export function looksLikeVisionModel(name: string): boolean {
  return /vision|vl|llava|moondream|bakllava|qwen2\.5vl|qwen3-vl/i.test(name);
}

export function resolveCaptionModel(ai: AiSettings): string {
  return ai.remoteLlmCaptionModel || ai.remoteLlmModel || DEFAULT_AI_SETTINGS.remoteLlmCaptionModel;
}

export function resolveVisionModel(ai: AiSettings): string {
  return ai.remoteLlmVisionModel ?? 'llava';
}

/** Dot-notation or informal slugs → valid xAI API model ids (same model family). */
const XAI_AGENT_SLUG_ALIASES: Record<string, string> = {
  'grok-4.1': 'grok-4-1-fast-non-reasoning',
  'grok-4.1-fast': 'grok-4-1-fast-non-reasoning',
  'grok-4.1-fast-reasoning': 'grok-4-1-fast-reasoning',
  'grok-4.1-fast-non-reasoning': 'grok-4-1-fast-non-reasoning',
};

/** Retired slugs outside the grok-4.1 family mapped to replacement API ids. */
const XAI_RETIRED_AGENT_MODELS: Record<string, string> = {
  'grok-4-fast-reasoning': 'grok-4-1-fast-reasoning',
  'grok-4-fast-non-reasoning': 'grok-4-1-fast-non-reasoning',
  'grok-4-0709': 'grok-4.3',
  'grok-3': 'grok-4.3',
  'grok-3-mini-fast': 'grok-4.3',
  'grok-code-fast-1': 'grok-build-0.1',
};

/** Resolve stored model slug to the xAI API model id used on the wire (does not upgrade 4.1 → 4.3). */
export function normalizeXaiAgentModel(model: string): string {
  const base = model.split(':')[0]?.trim() ?? model.trim();
  const lower = base.toLowerCase();
  const alias = XAI_AGENT_SLUG_ALIASES[lower];
  if (alias) return alias;
  const retired = XAI_RETIRED_AGENT_MODELS[lower];
  if (retired) return retired;
  if (/^grok$/i.test(base)) return 'grok-4.3';
  return base;
}

function usesXaiAgentEndpoint(ai: AiSettings): boolean {
  return ai.remoteLlmPreset === 'grok' || (ai.remoteLlmBaseUrl ?? '').includes('api.x.ai');
}

export function resolveAgentModel(ai: AiSettings): string | undefined {
  const raw = ai.remoteLlmAgentModel?.trim();
  if (!raw || raw === 'auto') return undefined;
  return usesXaiAgentEndpoint(ai) ? normalizeXaiAgentModel(raw) : raw;
}

/** True when normalizeAiSettings would add migrated structure missing from on-disk settings. */
export function migratedAiSettingsNeedPersist(
  raw: Partial<AiSettings> | undefined,
  normalized: AiSettings,
): boolean {
  if (!raw) return true;
  const fingerprint = (ai: Partial<AiSettings> | undefined) =>
    JSON.stringify({
      agentProvider: ai?.agentProvider,
      chat: ai?.aiModalityProviders?.chat?.provider,
      captioning: ai?.captioning?.provider,
      capabilities: ai?.aiCapabilities,
    });
  return fingerprint(raw) !== fingerprint(normalized);
}

export function normalizeAiSettings(raw: Partial<AiSettings> | undefined): AiSettings {
  const merged = { ...DEFAULT_AI_SETTINGS, ...raw };

  merged.captionProvider = migrateCaptionProvider(raw);
  merged.agentProvider = migrateAgentProvider(raw);
  merged.remoteLlmPreset = migrateRemoteLlmPreset(raw, merged.captionProvider);
  merged.remoteLlmBaseUrl = migrateRemoteLlmBaseUrl(raw, merged.remoteLlmPreset);
  merged.remoteLlmCaptionModel = migrateRemoteLlmCaptionModel(raw, merged.remoteLlmPreset);
  merged.remoteLlmVisionModel = migrateRemoteLlmVisionModel(
    raw,
    merged.remoteLlmPreset,
  );

  if (merged.remoteLlmPreset === 'ollama') {
    merged.remoteLlmBaseUrl = toOpenAiCompatibleBaseUrl(merged.remoteLlmBaseUrl);
    if (merged.remoteLlmVisionModel && looksLikeVisionModel(merged.remoteLlmCaptionModel)) {
      const presetConfig = REMOTE_LLM_PRESETS.find((p) => p.id === 'ollama');
      merged.remoteLlmCaptionModel =
        presetConfig ? presetCaptionModel(presetConfig) : 'llama3.2';
    }
  }

  // Keep deprecated field in sync for any legacy readers.
  merged.remoteLlmModel = merged.remoteLlmCaptionModel;

  if (!merged.remoteLlmApiKey && raw?.openAiApiKey) {
    merged.remoteLlmApiKey = raw.openAiApiKey;
  }

  if (!raw?.faceTier) {
    const auraPresent = AURAFACE_MODELS.filter((m) => m.expectedBytes > 0).every((m) =>
      isAuraFaceModelPresent(m),
    );
    merged.faceTier = auraPresent ? 'enhanced' : DEFAULT_AI_SETTINGS.faceTier;
  }

  if (!merged.cloudFaceProvider) {
    merged.cloudFaceProvider = DEFAULT_AI_SETTINGS.cloudFaceProvider;
  }

  if (!merged.awsRegion) {
    merged.awsRegion = DEFAULT_AI_SETTINGS.awsRegion;
  }

  if (!merged.likenessPreset) {
    merged.likenessPreset = detectLikenessPreset(merged);
  }

  if (!merged.faceAutoAssignPreset) {
    merged.faceAutoAssignPreset = detectAutoAssignPreset(merged);
  }

  if (merged.captionPrompt) {
    merged.captionPrompt =
      stripCaptionOutputFormatSuffix(merged.captionPrompt) || DEFAULT_CAPTION_PROMPT;
  }

  if (merged.agentPrompt) {
    merged.agentPrompt = merged.agentPrompt.trim() || DEFAULT_AGENT_PROMPT;
  }

  merged.agentEnabledTools = mergeAgentEnabledTools(raw?.agentEnabledTools);

  if (merged.nsfwCheckEnabled === undefined) {
    merged.nsfwCheckEnabled = DEFAULT_AI_SETTINGS.nsfwCheckEnabled ?? true;
  }
  if (merged.nsfwThreshold === undefined) {
    merged.nsfwThreshold = DEFAULT_AI_SETTINGS.nsfwThreshold ?? 0.7;
  }
  if (merged.videoFaceMode === undefined) {
    merged.videoFaceMode = DEFAULT_AI_SETTINGS.videoFaceMode ?? 'poster';
  }

  merged.captioning = migrateCaptioningSettings(raw, merged);
  merged.aiModalityProviders = migrateModalityProviders(raw, merged);
  merged.aiCapabilities = migrateAiCapabilities(raw, merged);
  syncFlatSettingsFromModalities(merged);

  if (!merged.xaiTtsVoiceId) {
    merged.xaiTtsVoiceId = 'eve';
  }

  return merged;
}

const DEPRECATED_AI_FIELDS = [
  'useOllamaWhenAvailable',
  'openAiCompatiblePreset',
  'ollamaBaseUrl',
  'ollamaModel',
  'openAiBaseUrl',
  'openAiModel',
  'openAiApiKey',
  'remoteLlmModel',
] as const;

/** Omit deprecated flat fields before persisting settings.json. */
export function stripDeprecatedAiFields(ai: import('../../../src/shared/types').AiSettings): import('../../../src/shared/types').AiSettings {
  const next = { ...ai };
  for (const key of DEPRECATED_AI_FIELDS) {
    delete (next as Record<string, unknown>)[key];
  }
  return next;
}

export function isClipModelCached(): boolean {
  try {
    const dir = modelsDir();
    if (!fs.existsSync(dir)) return false;
    const entries = fs.readdirSync(dir, { withFileTypes: true });
    return entries.some(
      (e) => e.isDirectory() && e.name.includes('clip') || e.name.includes('Xenova'),
    );
  } catch {
    return false;
  }
}
