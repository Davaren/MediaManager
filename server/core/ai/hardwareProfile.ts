import * as os from 'os';
import type {
  AiProfileRecommendation,
  AiSettings,
  CaptionProvider,
  FaceTier,
  HardwareProfile,
} from '../../../src/shared/types';
import { REMOTE_LLM_PRESETS } from '../../../src/shared/types';
import { normalizeAiSettings } from './aiSettingsMigration';

export function getHardwareProfile(): HardwareProfile {
  return {
    totalRamGb: Math.round(os.totalmem() / 1024 ** 3),
    cpuCount: os.cpus().length,
    platform: os.platform(),
  };
}

async function isLocalLlmDetected(baseUrl: string): Promise<boolean> {
  try {
    const res = await fetch(`${baseUrl.replace(/\/$/, '')}/models`, {
      signal: AbortSignal.timeout(2000),
    });
    return res.ok;
  } catch {
    return false;
  }
}

export function recommendFaceTier(profile: HardwareProfile): FaceTier {
  if (profile.totalRamGb >= 16) return 'enhanced';
  return 'essential';
}

export function recommendCaptionProvider(
  profile: HardwareProfile,
  localLlmDetected: boolean,
): CaptionProvider {
  if (profile.totalRamGb >= 16 && localLlmDetected) return 'remote';
  return 'none';
}

export async function getAiProfileRecommendation(
  settings?: Partial<AiSettings>,
): Promise<AiProfileRecommendation> {
  const ai = normalizeAiSettings(settings);
  const profile = getHardwareProfile();
  const ollamaPreset = REMOTE_LLM_PRESETS.find((p) => p.id === 'ollama');
  const ollamaBaseUrl = ai.remoteLlmPreset === 'ollama' ? ai.remoteLlmBaseUrl : ollamaPreset?.baseUrl ?? '';
  const ollamaDetected = ollamaBaseUrl ? await isLocalLlmDetected(ollamaBaseUrl) : false;

  return {
    profile,
    recommendedFaceTier: recommendFaceTier(profile),
    recommendedCaptionProvider: recommendCaptionProvider(profile, ollamaDetected),
    ollamaDetected,
  };
}
