import type { AiSettings, CaptionProviderStatus } from '../../../src/shared/types';
import { isAiCapabilityEnabled } from '../../../src/shared/aiCapabilities';
import { normalizeAiSettings } from './aiSettingsMigration';
import type { DecodedImage } from './imageDecode';
import type { CaptionOptions } from './remoteLlmClient';
import {
  checkCaptioningProviderStatus,
  describePhotoWithCaptioningProvider,
} from './providers/registry';

export function shouldUseCaptions(
  ai: AiSettings,
  options: { useCaptions?: boolean; useOllama?: boolean },
): boolean {
  const settings = normalizeAiSettings(ai);
  if (!isAiCapabilityEnabled(settings, 'visionCaptions')) return false;
  if (options.useCaptions === false || options.useOllama === false) return false;
  return true;
}

export async function checkCaptionProviderStatus(settings: AiSettings): Promise<CaptionProviderStatus> {
  const ai = normalizeAiSettings(settings);
  if (!isAiCapabilityEnabled(ai, 'visionCaptions')) {
    return { provider: 'none', available: true };
  }

  const status = await checkCaptioningProviderStatus(ai);
  return {
    provider: 'remote',
    available: status.available,
    model: status.model,
    visionModel: status.visionModel,
    captionModel: status.captionModel,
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
  if (!isAiCapabilityEnabled(ai, 'visionCaptions')) return null;
  const base64 = await (await import('./imageDecode')).imagePathToBase64Jpeg(filePath, photoId);
  if (!base64) return null;
  return describePhotoWithCaptioningProvider(base64, ai, options);
}

export async function describePhotoWithCaptionFromDecoded(
  decoded: DecodedImage,
  settings: AiSettings,
  options?: CaptionOptions,
): Promise<{ caption: string; tags: string[] } | null> {
  const ai = normalizeAiSettings(settings);
  if (!isAiCapabilityEnabled(ai, 'visionCaptions')) return null;
  const { decodedToBase64Jpeg } = await import('./imageDecode');
  const base64 = await decodedToBase64Jpeg(decoded);
  if (!base64) return null;
  return describePhotoWithCaptioningProvider(base64, ai, options);
}
