export type EmbeddedPlatform = 'desktop' | 'mobile';

export interface EmbeddedGemmaProfile {
  id: string;
  label: string;
  modelId: string;
  dtype: string;
  device: 'cpu' | 'webgpu' | 'wasm';
  maxNewTokens: number;
  /** Lower cap for tool-call turns (search, list, etc.). */
  maxNewTokensToolCall: number;
  /** Cap for plain-text reply turns. */
  maxNewTokensReply: number;
  /** Rough download size hint for UI (bytes). */
  estimatedBytes: number;
}

const DESKTOP_QUALITY_PROFILE: EmbeddedGemmaProfile = {
  id: 'gemma-3-1b',
  label: 'Gemma 3 1B (Quality)',
  modelId: 'onnx-community/gemma-3-1b-it-ONNX-GQA',
  dtype: 'q4',
  device: 'cpu',
  maxNewTokens: 512,
  maxNewTokensToolCall: 64,
  maxNewTokensReply: 256,
  estimatedBytes: 700_000_000,
};

export const EMBEDDED_GEMMA_PROFILES: Record<EmbeddedPlatform, EmbeddedGemmaProfile> = {
  desktop: {
    id: 'gemma-3-270m',
    label: 'Gemma 3 270M',
    modelId: 'onnx-community/gemma-3-270m-it-ONNX',
    dtype: 'q4f16',
    device: 'cpu',
    maxNewTokens: 384,
    maxNewTokensToolCall: 64,
    maxNewTokensReply: 256,
    estimatedBytes: 200_000_000,
  },
  mobile: {
    id: 'gemma-3-270m',
    label: 'Gemma 3 270M',
    modelId: 'onnx-community/gemma-3-270m-it-ONNX',
    dtype: 'q4f16',
    device: 'webgpu',
    maxNewTokens: 384,
    maxNewTokensToolCall: 96,
    maxNewTokensReply: 256,
    estimatedBytes: 200_000_000,
  },
};

export function resolveEmbeddedPlatform(isMobile: boolean): EmbeddedPlatform {
  return isMobile ? 'mobile' : 'desktop';
}

export function resolveEmbeddedGemmaProfile(isMobile: boolean): EmbeddedGemmaProfile {
  return EMBEDDED_GEMMA_PROFILES[resolveEmbeddedPlatform(isMobile)];
}

export function resolveEmbeddedGemmaProfileByRef(
  ref: string | undefined,
  isMobile: boolean,
): EmbeddedGemmaProfile {
  const trimmed = ref?.trim();
  if (!trimmed || trimmed === 'auto') {
    return resolveEmbeddedGemmaProfile(isMobile);
  }
  if (trimmed === 'gemma-3-1b' || trimmed === DESKTOP_QUALITY_PROFILE.modelId) {
    return DESKTOP_QUALITY_PROFILE;
  }
  const match = Object.values(EMBEDDED_GEMMA_PROFILES).find(
    (p) => p.id === trimmed || p.modelId === trimmed,
  );
  return match ?? resolveEmbeddedGemmaProfile(isMobile);
}

export function modelIdFromProfileRef(ref: string | undefined, isMobile: boolean): string {
  return resolveEmbeddedGemmaProfileByRef(ref, isMobile).modelId;
}

export { DESKTOP_QUALITY_PROFILE };
