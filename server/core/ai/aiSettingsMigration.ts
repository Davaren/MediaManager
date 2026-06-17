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
import { detectLikenessPreset } from '../../../src/shared/likenessPresets';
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
  return /vision|vl|llava|moondream|bakllava|qwen2\.5vl|qwen3-vl|qwen3\.6/i.test(name);
}

export function resolveCaptionModel(ai: AiSettings): string {
  return ai.remoteLlmCaptionModel || ai.remoteLlmModel || DEFAULT_AI_SETTINGS.remoteLlmCaptionModel;
}

export function resolveVisionModel(ai: AiSettings): string {
  return ai.remoteLlmVisionModel ?? 'llava';
}

export function resolveAgentModel(ai: AiSettings): string | undefined {
  return ai.remoteLlmAgentModel?.trim() || undefined;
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

  if (merged.captionPrompt) {
    merged.captionPrompt =
      stripCaptionOutputFormatSuffix(merged.captionPrompt) || DEFAULT_CAPTION_PROMPT;
  }

  if (merged.agentPrompt) {
    merged.agentPrompt = merged.agentPrompt.trim() || DEFAULT_AGENT_PROMPT;
  }

  merged.agentEnabledTools = mergeAgentEnabledTools(raw?.agentEnabledTools);

  return merged;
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
