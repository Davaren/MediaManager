import { createRequire } from 'module';
import { pipeline, env, RawImage, type ZeroShotImageClassificationPipeline } from '@huggingface/transformers';
import type { SceneTagScore } from '../../../src/shared/types';
import { modelsDir } from '../paths';
import { clipInferenceSemaphore } from '../semaphore';
import { decodeImageForAnalysis, type DecodedImage } from './imageDecode';
export const SCENE_LABELS = [
  'portrait',
  'group photo',
  'landscape',
  'cityscape',
  'indoor',
  'outdoor',
  'wedding',
  'party',
  'beach',
  'mountains',
  'food',
  'pet',
  'baby',
  'sports',
  'night',
  'sunset',
  'architecture',
  'nature',
  'selfie',
  'document',
];

let classifier: ZeroShotImageClassificationPipeline | null = null;
let loadPromise: Promise<ZeroShotImageClassificationPipeline> | null = null;
let rawImagePatched = false;

/** CLIP uses RawImage.toSharp() on pixel buffers; sharp 0.34+ needs an explicit pipeline colourspace. */
export function patchRawImageToSharp(): void {
  if (rawImagePatched) return;
  rawImagePatched = true;

  const requireTransformers = createRequire(require.resolve('@huggingface/transformers'));
  const sharp = requireTransformers('sharp') as typeof import('sharp');

  RawImage.prototype.toSharp = function toSharpWithColourspace(this: RawImage) {
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    const sharpFn = sharp as any;
    return sharpFn(Buffer.from(this.data), {
      raw: {
        width: this.width,
        height: this.height,
        channels: this.channels,
      },
    }).pipelineColourspace('srgb');
  };
}

export async function ensureSceneClassifier(): Promise<ZeroShotImageClassificationPipeline> {
  patchRawImageToSharp();
  if (classifier) return classifier;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      env.cacheDir = modelsDir();
      env.allowLocalModels = true;
      env.allowRemoteModels = true;
      const instance = await pipeline('zero-shot-image-classification', 'Xenova/clip-vit-base-patch32');
      classifier = instance;
      return instance;
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

function sceneTagsFromClassifierOutput(
  raw: unknown,
  minConfidence: number,
): SceneTagScore[] {
  const results = (Array.isArray(raw) ? raw : [raw]) as Array<{ label: string; score: number }>;
  return results
    .map((r) => ({ tag: String(r.label), score: Number(r.score) }))
    .filter((r) => r.score >= minConfidence * 0.5)
    .sort((a, b) => b.score - a.score)
    .slice(0, 8);
}

export async function classifySceneFromDecoded(
  decoded: DecodedImage,
  minConfidence: number,
): Promise<SceneTagScore[]> {
  const clf = await ensureSceneClassifier();
  const image = new RawImage(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
    4,
  );

  const raw = await clipInferenceSemaphore.acquire(() =>
    clf(image, SCENE_LABELS, { hypothesis_template: 'a photo of {}' }),
  );
  return sceneTagsFromClassifierOutput(raw, minConfidence);
}

export async function classifyScene(
  filePath: string,
  photoId: string,
  minConfidence: number,
): Promise<SceneTagScore[]> {
  const decoded = await decodeImageForAnalysis(filePath, photoId);
  if (!decoded) return [];
  return classifySceneFromDecoded(decoded, minConfidence);
}

export function resetSceneClassifier(): void {
  classifier = null;
  loadPromise = null;
}

const ORIENTATION_LABELS = ['upright photo', 'sideways photo', 'upside down photo'];

/** Comparative CLIP orientation score (higher = more upright vs sideways/upside-down). */
export function orientationScoreFromResults(
  results: Array<{ label: string; score: number }>,
): number {
  const upright = Number(results.find((r) => r.label === 'upright photo')?.score ?? 0);
  const sideways = Number(results.find((r) => r.label === 'sideways photo')?.score ?? 0);
  const upsideDown = Number(results.find((r) => r.label === 'upside down photo')?.score ?? 0);
  return upright - Math.max(sideways, upsideDown);
}

/** CLIP score for how upright a decoded image appears (higher = more upright). */
export async function uprightScoreFromDecoded(decoded: DecodedImage): Promise<number> {
  const clf = await ensureSceneClassifier();
  const image = new RawImage(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
    4,
  );

  const raw = await clipInferenceSemaphore.acquire(() =>
    clf(image, ORIENTATION_LABELS, { hypothesis_template: 'a {}' }),
  );
  const results = (Array.isArray(raw) ? raw : [raw]) as Array<{ label: string; score: number }>;
  return orientationScoreFromResults(results);
}
