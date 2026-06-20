import { pipeline, env, type TextGenerationPipeline } from '@huggingface/transformers';
import * as os from 'os';
import type { EmbeddedGemmaProfile } from '../../../../src/shared/embeddedLlm/profiles';
import { embeddedGemmaCacheRoot } from './download';

type ProgressInfo = {
  status?: string;
  loaded?: number;
  total?: number;
  file?: string;
  name?: string;
};

export type EmbeddedGeneratorOptions = {
  onProgress?: (label: string, done: number, total: number) => void;
};

let generator: TextGenerationPipeline | null = null;
let loadPromise: Promise<TextGenerationPipeline> | null = null;
let loadedProfile: EmbeddedGemmaProfile | null = null;

export async function ensureEmbeddedGenerator(
  profile: EmbeddedGemmaProfile,
  options?: EmbeddedGeneratorOptions,
): Promise<TextGenerationPipeline> {
  if (generator && loadedProfile?.modelId === profile.modelId) return generator;
  if (loadPromise && loadedProfile?.modelId === profile.modelId) return loadPromise;

  generator = null;
  loadPromise = (async () => {
    try {
      const cacheRoot = embeddedGemmaCacheRoot();
      env.cacheDir = cacheRoot;
      env.allowLocalModels = true;

      const onProgress = options?.onProgress;
      const progress_callback = onProgress
        ? (info: ProgressInfo) => {
            if (info.status === 'progress_total' && info.loaded != null && info.total != null) {
              const label = info.file ?? info.name ?? 'Downloading Gemma model…';
              onProgress(label, info.loaded, info.total);
            }
          }
        : null;

      const instance = await pipeline('text-generation', profile.modelId, {
        dtype: profile.dtype as 'q4',
        device: profile.device,
        cache_dir: cacheRoot,
        progress_callback,
        session_options: {
          intraOpNumThreads: Math.min(4, Math.max(1, os.cpus().length)),
          interOpNumThreads: 1,
        },
      });
      generator = instance;
      loadedProfile = profile;
      return instance;
    } catch (err) {
      loadPromise = null;
      throw err;
    }
  })();

  return loadPromise;
}

export function resetEmbeddedGenerator(): void {
  generator = null;
  loadPromise = null;
  loadedProfile = null;
}

export function getLoadedEmbeddedProfile(): EmbeddedGemmaProfile | null {
  return loadedProfile;
}
