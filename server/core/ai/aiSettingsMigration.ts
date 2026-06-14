import * as fs from 'fs';
import type { AiSettings, RemoteLlmPreset } from '../../../src/shared/types';
import {
  AURAFACE_EMBEDDING_VERSION,
  CLOUD_FACE_EMBEDDING_VERSION,
  DEFAULT_AI_SETTINGS,
  FACE_API_EMBEDDING_VERSION,
  REMOTE_LLM_PRESETS,
} from '../../../src/shared/types';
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

function migrateCaptionProvider(raw: Partial<AiSettings> | undefined): AiSettings['captionProvider'] {
  const rawProvider = raw?.captionProvider as string | undefined;
  if (rawProvider === 'ollama' || rawProvider === 'openai-compatible') return 'remote';
  if (raw?.captionProvider) return raw.captionProvider;
  if (raw?.useOllamaWhenAvailable === true) return 'remote';
  return DEFAULT_AI_SETTINGS.captionProvider;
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

function migrateRemoteLlmModel(raw: Partial<AiSettings> | undefined, preset: RemoteLlmPreset): string {
  if (raw?.remoteLlmModel) return raw.remoteLlmModel;

  const rawProvider = raw?.captionProvider as string | undefined;
  if (rawProvider === 'ollama' && raw?.ollamaModel) return raw.ollamaModel;
  if (raw?.openAiModel) return raw.openAiModel;
  if (raw?.ollamaModel && preset === 'ollama') return raw.ollamaModel;

  const presetConfig = REMOTE_LLM_PRESETS.find((p) => p.id === preset);
  if (presetConfig?.defaultModel) return presetConfig.defaultModel;
  return DEFAULT_AI_SETTINGS.remoteLlmModel;
}

export function normalizeAiSettings(raw: Partial<AiSettings> | undefined): AiSettings {
  const merged = { ...DEFAULT_AI_SETTINGS, ...raw };

  merged.captionProvider = migrateCaptionProvider(raw);
  merged.remoteLlmPreset = migrateRemoteLlmPreset(raw, merged.captionProvider);
  merged.remoteLlmBaseUrl = migrateRemoteLlmBaseUrl(raw, merged.remoteLlmPreset);
  merged.remoteLlmModel = migrateRemoteLlmModel(raw, merged.remoteLlmPreset);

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
