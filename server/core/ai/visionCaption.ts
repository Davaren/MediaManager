import type { AiSettings, CaptionProviderStatus } from '../../../src/shared/types';
import { normalizeAiSettings } from './aiSettingsMigration';
import {
  checkRemoteLlmStatus,
  describePhotoWithRemoteLlm,
  type CaptionOptions,
} from './remoteLlmClient';

export function shouldUseCaptions(
  ai: AiSettings,
  options: { useCaptions?: boolean; useOllama?: boolean },
): boolean {
  const settings = normalizeAiSettings(ai);
  if (settings.captionProvider === 'none') return false;
  if (options.useCaptions === false || options.useOllama === false) return false;
  return true;
}

export async function checkCaptionProviderStatus(settings: AiSettings): Promise<CaptionProviderStatus> {
  const ai = normalizeAiSettings(settings);
  if (ai.captionProvider === 'none') {
    return { provider: 'none', available: true };
  }

  const status = await checkRemoteLlmStatus(ai);
  return {
    provider: 'remote',
    available: status.available,
    model: status.model,
    error: status.error,
  };
}

export async function describePhotoWithCaptionProvider(
  filePath: string,
  photoId: string,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const ai = normalizeAiSettings(settings);
  if (ai.captionProvider === 'none') return null;
  return describePhotoWithRemoteLlm(filePath, photoId, ai, options);
}
