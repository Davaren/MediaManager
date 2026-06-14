import { createRequire } from 'module';
import { pipeline, env, RawImage, type ZeroShotImageClassificationPipeline } from '@huggingface/transformers';
import type { SceneTagScore } from '../../../src/shared/types';
import { modelsDir } from '../paths';
import { decodeImageForAnalysis } from './imageDecode';
import { agentLog } from './debugLog';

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
function patchRawImageToSharp(): void {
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

  // #region agent log
  agentLog('sceneClassification.ts:patch', 'RawImage.toSharp patched', {}, 'H-patch');
  // #endregion
}

export async function ensureSceneClassifier(): Promise<ZeroShotImageClassificationPipeline> {
  patchRawImageToSharp();
  if (classifier) return classifier;
  if (loadPromise) return loadPromise;

  loadPromise = (async () => {
    try {
      env.cacheDir = modelsDir();
      env.allowLocalModels = true;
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

export async function classifyScene(
  filePath: string,
  photoId: string,
  minConfidence: number,
): Promise<SceneTagScore[]> {
  const clf = await ensureSceneClassifier();

  const decoded = await decodeImageForAnalysis(filePath, photoId);
  if (!decoded) return [];

  const image = new RawImage(
    new Uint8ClampedArray(decoded.data),
    decoded.width,
    decoded.height,
    4,
  );

  try {
    const raw = await clf(image, SCENE_LABELS, { hypothesis_template: 'a photo of {}' });
    const results = (Array.isArray(raw) ? raw : [raw]) as Array<{ label: string; score: number }>;

    return results
      .map((r) => ({ tag: String(r.label), score: Number(r.score) }))
      .filter((r) => r.score >= minConfidence * 0.5)
      .sort((a, b) => b.score - a.score)
      .slice(0, 8);
  } catch (err) {
    // #region agent log
    agentLog(
      'sceneClassification.ts:classify',
      'classifyScene failed',
      { message: String((err as Error)?.message ?? err), w: decoded.width, h: decoded.height },
      'H-B2',
    );
    // #endregion
    throw err;
  }
}

export function resetSceneClassifier(): void {
  classifier = null;
  loadPromise = null;
}
