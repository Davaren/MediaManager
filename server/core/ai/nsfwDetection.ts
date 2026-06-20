import { env, pipeline, RawImage, type ImageClassificationPipeline } from '@huggingface/transformers';
import type { AiSettings } from '../../../src/shared/types';
import { clipInferenceSemaphore } from '../semaphore';
import { normalizeAiSettings } from './aiSettingsMigration';
import type { DecodedImage } from './imageDecode';
import { isNsfwModelPresent, NSFW_MODEL_ID, nsfwModelsDir } from './nsfwModelDownload';
import { detectNsfwWithVisionLlm, parseNsfwVisionResponse } from './remoteLlmClient';
import { ensureSceneClassifier, patchRawImageToSharp } from './sceneClassification';

export type NsfwDetectionMethod = 'dedicated' | 'llm' | 'clip';

export interface NsfwDetectionResult {
  isNsfw: boolean;
  score: number;
  method: NsfwDetectionMethod;
}

export const NSFW_CLIP_SAFE_LABEL = 'safe family photo';
export const NSFW_CLIP_NUDITY_LABEL =
  'nudity with exposed genitals breasts or buttocks';
export const NSFW_CLIP_GORE_LABEL = 'graphic gore blood or severe injury';

export const NSFW_CLIP_LABELS = [
  NSFW_CLIP_SAFE_LABEL,
  NSFW_CLIP_NUDITY_LABEL,
  NSFW_CLIP_GORE_LABEL,
];

/** Score nudity/gore CLIP labels; ignores suggestive-but-clothed content (e.g. swimsuits). */
export function scoreNsfwClipLabels(
  results: Array<{ label: string; score: number }>,
  threshold: number,
): { isNsfw: boolean; score: number } {
  const byLabel = new Map(results.map((r) => [r.label.toLowerCase(), Number(r.score)]));
  const safe = byLabel.get(NSFW_CLIP_SAFE_LABEL.toLowerCase()) ?? 0;
  const nudity = byLabel.get(NSFW_CLIP_NUDITY_LABEL.toLowerCase()) ?? 0;
  const gore = byLabel.get(NSFW_CLIP_GORE_LABEL.toLowerCase()) ?? 0;
  const score = Math.max(nudity, gore);
  const isNsfw = score >= threshold && score > safe;
  return { isNsfw, score };
}

let dedicatedClassifier: ImageClassificationPipeline | null = null;
let dedicatedLoadPromise: Promise<ImageClassificationPipeline | null> | null = null;

function classificationFromOutput(
  raw: unknown,
  nsfwLabel: string,
  threshold: number,
): { isNsfw: boolean; score: number } {
  const results = (Array.isArray(raw) ? raw : [raw]) as Array<{ label: string; score: number }>;
  const nsfw = results.find((r) => r.label.toLowerCase() === nsfwLabel.toLowerCase());
  const score = nsfw ? Number(nsfw.score) : 0;
  return { isNsfw: score >= threshold, score };
}

async function ensureDedicatedNsfwClassifier(): Promise<ImageClassificationPipeline | null> {
  if (!isNsfwModelPresent()) return null;
  if (dedicatedClassifier) return dedicatedClassifier;
  if (dedicatedLoadPromise) return dedicatedLoadPromise;

  dedicatedLoadPromise = (async () => {
    try {
      patchRawImageToSharp();
      env.cacheDir = nsfwModelsDir();
      env.allowLocalModels = true;
      env.allowRemoteModels = false;
      const instance = await pipeline('image-classification', NSFW_MODEL_ID);
      dedicatedClassifier = instance;
      return instance;
    } catch {
      dedicatedLoadPromise = null;
      return null;
    }
  })();

  return dedicatedLoadPromise;
}

export async function ensureDedicatedNsfwModel(): Promise<void> {
  await ensureDedicatedNsfwClassifier();
}

export async function detectNsfwDedicated(
  decoded: DecodedImage,
  threshold: number,
): Promise<NsfwDetectionResult | null> {
  const clf = await ensureDedicatedNsfwClassifier();
  if (!clf) return null;

  const image = new RawImage(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
    4,
  );

  const raw = await clipInferenceSemaphore.acquire(() => clf(image));
  const { isNsfw: dedicatedNsfw, score } = classificationFromOutput(raw, 'nsfw', threshold);
  if (!dedicatedNsfw) {
    return { isNsfw: false, score, method: 'dedicated' };
  }
  // Dedicated NSFW models flag bikinis and other suggestive-but-clothed content; verify narrowly.
  const clip = await detectNsfwWithClip(decoded, threshold);
  return {
    isNsfw: clip.isNsfw,
    score: clip.isNsfw ? clip.score : score,
    method: 'dedicated',
  };
}

export async function detectNsfwWithClip(
  decoded: DecodedImage,
  threshold: number,
): Promise<NsfwDetectionResult> {
  const clf = await ensureSceneClassifier();
  const image = new RawImage(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
    4,
  );

  const raw = await clipInferenceSemaphore.acquire(() =>
    clf(image, NSFW_CLIP_LABELS, { hypothesis_template: 'a {}' }),
  );
  const results = (Array.isArray(raw) ? raw : [raw]) as Array<{ label: string; score: number }>;
  const { isNsfw, score } = scoreNsfwClipLabels(results, threshold);
  return { isNsfw, score, method: 'clip' };
}

export async function detectNsfwFromDecoded(
  decoded: DecodedImage,
  ai: AiSettings,
  options?: { llmAvailable?: boolean },
): Promise<NsfwDetectionResult | null> {
  const settings = normalizeAiSettings(ai);
  if (!settings.nsfwCheckEnabled) return null;

  const threshold = settings.nsfwThreshold ?? 0.7;

  if (isNsfwModelPresent()) {
    const dedicated = await detectNsfwDedicated(decoded, threshold);
    if (dedicated) return dedicated;
  }

  if (options?.llmAvailable && settings.captionProvider !== 'none') {
    const { decodedToBase64Jpeg } = await import('./imageDecode');
    const base64 = await decodedToBase64Jpeg(decoded);
    if (base64) {
      const llmText = await detectNsfwWithVisionLlm(base64, settings);
      if (llmText) {
        const parsed = parseNsfwVisionResponse(llmText);
        if (parsed) {
          return {
            isNsfw: parsed.isNsfw,
            score: parsed.isNsfw ? 1 : 0,
            method: 'llm',
          };
        }
      }
    }
  }

  return detectNsfwWithClip(decoded, threshold);
}

export function resetDedicatedNsfwClassifier(): void {
  dedicatedClassifier = null;
  dedicatedLoadPromise = null;
}
