import type { RemoteLlmPreset } from './types';
import { REMOTE_LLM_PRESETS } from './types';

export type AiModality =
  | 'chat'
  | 'captioning'
  | 'imageGeneration'
  | 'videoGeneration'
  | 'tts'
  | 'voiceRealtime';

export type AiProviderKind =
  | 'none'
  | 'embedded'
  | 'ollama'
  | 'openai_compatible'
  | 'xai'
  | 'openai'
  | 'openrouter'
  | 'comfyui'
  | 'custom';

/** Bundled ComfyUI workflow preset ids (stored in connection.model). */
export type ComfyuiWorkflowPresetId =
  | 'flux-txt2img'
  | 'qwen-rapid-aio'
  | 'sdxl-img2img'
  | 'wan-video';

export const COMFYUI_WORKFLOW_PRESETS: { id: ComfyuiWorkflowPresetId; label: string; modality: 'image' | 'video' }[] = [
  { id: 'qwen-rapid-aio', label: 'Qwen (text or image edit)', modality: 'image' },
  { id: 'flux-txt2img', label: 'Flux (text or image-to-image)', modality: 'image' },
  { id: 'sdxl-img2img', label: 'SDXL (text or image-to-image)', modality: 'image' },
  { id: 'wan-video', label: 'Wan video (text or image-to-video)', modality: 'video' },
];

export interface ComfyuiConnectionSettings {
  /** Image: checkpoint filename. Video (Wan): UNET / diffusion model in diffusion_models/. */
  checkpoint?: string;
  /** Video i2v: UNET when a reference image is supplied. */
  referenceCheckpoint?: string;
  /** Wan video: text encoder (e.g. umt5_xxl_fp8_e4m3fn_scaled.safetensors). */
  clip?: string;
  /** Wan video: VAE (e.g. wan_2.1_vae.safetensors). */
  vae?: string;
  /** Wan i2v: CLIP vision (e.g. clip_vision_h.safetensors). */
  clipVision?: string;
  /** SDXL / Flux IP-Adapter weights (e.g. ip-adapter-plus_sdxl_vit-h.safetensors). */
  ipAdapter?: string;
  /** IP-Adapter strength 0–1 (default 0.7). Overrides personIpAdapterWeight when set. */
  ipAdapterWeight?: number;
  /** IP-Adapter strength for person likeness on Qwen when ipAdapterWeight is unset (default 0.85). */
  personIpAdapterWeight?: number;
  customWorkflowPath?: string;
  negativePrompt?: string;
  nodeMapping?: Record<string, string>;
}

/** Default max wait for image generation jobs (seconds). */
export const DEFAULT_IMAGE_GENERATION_TIMEOUT_SEC = 600;

/** Default max wait for video generation jobs (seconds). */
export const DEFAULT_VIDEO_GENERATION_TIMEOUT_SEC = 1800;

const MIN_GENERATION_TIMEOUT_SEC = 30;
const MAX_GENERATION_TIMEOUT_SEC = 7200;

export function defaultGenerationTimeoutSec(kind: 'image' | 'video'): number {
  return kind === 'video' ? DEFAULT_VIDEO_GENERATION_TIMEOUT_SEC : DEFAULT_IMAGE_GENERATION_TIMEOUT_SEC;
}

export function resolveGenerationTimeoutMs(
  conn: AiProviderConnection | undefined,
  kind: 'image' | 'video',
): number {
  const defaultSec = defaultGenerationTimeoutSec(kind);
  const raw = conn?.generationTimeoutSec ?? defaultSec;
  const sec = Number.isFinite(raw)
    ? Math.min(MAX_GENERATION_TIMEOUT_SEC, Math.max(MIN_GENERATION_TIMEOUT_SEC, Math.round(raw)))
    : defaultSec;
  return sec * 1000;
}

export interface AiProviderConnection {
  kind: AiProviderKind;
  baseUrl?: string;
  apiKey?: string;
  model?: string;
  /** Max seconds to wait for image/video generation (per modality config). */
  generationTimeoutSec?: number;
  /** Ollama only: image-understanding step before caption formatting */
  visionModel?: string;
  extraHeaders?: Record<string, string>;
  /** When true, omit per-modality apiKey and use shared remoteLlmApiKey */
  useSharedApiKey?: boolean;
  comfyui?: ComfyuiConnectionSettings;
}

export interface AiModalityConfig {
  provider: AiProviderConnection;
}

export interface AiCaptioningSettings {
  provider: AiProviderConnection;
  captionPrompt?: string;
  useForNsfwVisionFallback?: boolean;
}

export interface AiProviderPreset {
  id: AiProviderKind | RemoteLlmPreset;
  label: string;
  modalities: AiModality[];
  defaultBaseUrl?: string;
  defaultModels: Partial<Record<AiModality, string>>;
  defaultVisionModel?: string;
  extraHeaders?: Record<string, string>;
  description?: string;
  captionModelHint?: string;
  visionModelHint?: string;
  agentModelHint?: string;
}

export const AI_PROVIDER_PRESETS: AiProviderPreset[] = [
  {
    id: 'embedded',
    label: 'Gemma (on-device)',
    modalities: ['chat'],
    defaultModels: { chat: 'auto' },
    description: 'Runs Gemma locally via transformers.js — no API key or Ollama required.',
    agentModelHint: 'Auto-selects Gemma 3 270M on desktop or mobile. Use gemma-3-1b for Quality (1B).',
  },
  {
    id: 'ollama',
    label: 'Ollama (local)',
    modalities: ['chat', 'captioning'],
    defaultBaseUrl: 'http://127.0.0.1:11434/v1',
    defaultModels: { chat: 'qwen3.6', captioning: 'llama3.2' },
    defaultVisionModel: 'llama3.2-vision',
    description: 'Runs locally via Ollama — no API key required.',
    captionModelHint: 'Text model for CAPTION:/TAGS: formatting after vision step.',
    visionModelHint: 'Vision model for /api/chat image understanding.',
    agentModelHint: 'Any capable local chat model.',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    modalities: ['chat', 'captioning', 'imageGeneration'],
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModels: {
      chat: 'gpt-4o-mini',
      captioning: 'gpt-4o-mini',
      imageGeneration: 'dall-e-3',
    },
    description: 'OpenAI-compatible API with built-in vision.',
    captionModelHint: 'Use a vision-capable model (e.g. gpt-4o-mini).',
    agentModelHint: 'Any capable OpenAI chat model.',
  },
  {
    id: 'openrouter',
    label: 'OpenRouter',
    modalities: ['chat', 'captioning'],
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModels: { chat: 'openai/gpt-4o-mini', captioning: 'openai/gpt-4o-mini' },
    extraHeaders: {
      'HTTP-Referer': 'https://mediamanager.app',
      'X-Title': 'Media Manager',
    },
    description: 'Route to many models through OpenRouter.',
    captionModelHint: 'Preferred: openai/gpt-4o-mini or another vision model.',
    agentModelHint: 'Any capable chat model routed through OpenRouter.',
  },
  {
    id: 'xai',
    label: 'Grok (xAI)',
    modalities: ['chat', 'captioning', 'imageGeneration', 'videoGeneration', 'tts', 'voiceRealtime'],
    defaultBaseUrl: 'https://api.x.ai/v1',
    defaultModels: {
      chat: 'grok-4.3',
      captioning: 'grok-2-vision-1212',
      imageGeneration: 'grok-imagine-image-quality',
      videoGeneration: 'grok-imagine-video',
      tts: 'eve',
      voiceRealtime: 'grok-voice-latest',
    },
    description: 'xAI vision, chat, imagine, and voice APIs.',
    captionModelHint: 'Preferred: grok-2-vision-1212 for photo captions.',
    agentModelHint: 'Preferred: grok-4.3 for Library Assistant.',
  },
  {
    id: 'custom',
    label: 'Custom',
    modalities: ['chat', 'captioning', 'imageGeneration'],
    defaultBaseUrl: '',
    defaultModels: {},
    description: 'Any OpenAI-compatible endpoint.',
    captionModelHint: 'Use a model that accepts image input.',
    agentModelHint: 'Any OpenAI-compatible chat model.',
  },
  {
    id: 'comfyui',
    label: 'ComfyUI (local)',
    modalities: ['imageGeneration', 'videoGeneration'],
    defaultBaseUrl: 'http://127.0.0.1:8188',
    defaultModels: {
      imageGeneration: 'qwen-rapid-aio',
      videoGeneration: 'wan-video',
    },
    description: 'Local ComfyUI instance — no API key required.',
  },
];

export function remoteLlmPresetToProviderKind(preset: RemoteLlmPreset): AiProviderKind {
  if (preset === 'ollama') return 'ollama';
  if (preset === 'grok') return 'xai';
  if (preset === 'openai') return 'openai';
  if (preset === 'openrouter') return 'openrouter';
  return 'custom';
}

export function providerKindToRemoteLlmPreset(kind: AiProviderKind): RemoteLlmPreset {
  if (kind === 'ollama') return 'ollama';
  if (kind === 'xai') return 'grok';
  if (kind === 'openai') return 'openai';
  if (kind === 'openrouter') return 'openrouter';
  if (kind === 'openai_compatible') return 'openai';
  if (kind === 'embedded' || kind === 'comfyui') return 'custom';
  return 'custom';
}

export function presetForKind(kind: AiProviderKind): AiProviderPreset | undefined {
  const id = kind === 'openai_compatible' ? 'openai' : kind;
  if (id === 'none') return undefined;
  return AI_PROVIDER_PRESETS.find((p) => p.id === id);
}

export function presetsForModality(modality: AiModality): AiProviderPreset[] {
  return AI_PROVIDER_PRESETS.filter((p) => p.modalities.includes(modality));
}

export function presetIdForProviderKind(kind: AiProviderKind): AiProviderPreset['id'] | '' {
  if (kind === 'none') return '';
  if (kind === 'xai') return 'xai';
  if (kind === 'openai_compatible') return 'openai';
  if (kind === 'embedded') return 'embedded';
  return kind;
}

export function defaultConnectionForPreset(
  presetId: AiProviderKind | RemoteLlmPreset,
  modality: AiModality,
): AiProviderConnection {
  const normalizedId = presetId === 'grok' ? 'xai' : presetId;
  const preset = AI_PROVIDER_PRESETS.find((p) => p.id === normalizedId);
  const kind =
    presetId === 'grok'
      ? 'xai'
      : presetId === 'ollama' ||
          presetId === 'openai' ||
          presetId === 'openrouter' ||
          presetId === 'custom' ||
          presetId === 'comfyui' ||
          presetId === 'embedded' ||
          presetId === 'xai'
        ? (presetId as AiProviderKind)
        : 'openai_compatible';
  const conn: AiProviderConnection = {
    kind: kind === 'none' ? 'none' : kind,
    baseUrl: preset?.defaultBaseUrl,
    model: preset?.defaultModels[modality],
    extraHeaders: preset?.extraHeaders,
  };
  if (kind === 'ollama' && modality === 'captioning' && preset?.defaultVisionModel) {
    conn.visionModel = preset.defaultVisionModel;
  }
  return conn;
}

export const DEFAULT_CAPTIONING_SETTINGS: AiCaptioningSettings = {
  provider: { kind: 'none' },
  useForNsfwVisionFallback: true,
};

export function connectionKindEnabled(conn: AiProviderConnection | undefined): boolean {
  return Boolean(conn && conn.kind !== 'none');
}

export function isEmbeddedChatProvider(settings: {
  aiModalityProviders?: Partial<Record<'chat', AiModalityConfig>>;
}): boolean {
  return settings.aiModalityProviders?.chat?.provider?.kind === 'embedded';
}

/** `auto` is valid only for on-device Gemma; remote APIs need a real model id. */
export function sanitizeRemoteChatModel(
  kind: AiProviderKind,
  model: string | undefined,
): string | undefined {
  const trimmed = model?.trim();
  if (!trimmed || trimmed === 'auto') {
    if (kind === 'embedded' || kind === 'none') return trimmed;
    return defaultConnectionForPreset(kind, 'chat').model;
  }
  return trimmed;
}
