import { parentPort } from 'worker_threads';
import { pipeline, env, type TextGenerationPipeline } from '@huggingface/transformers';
import { toPipelineChatMessages } from '../../../../src/shared/embeddedLlm/messages';
import { parsePipelineGenerationOutput } from '../../../../src/shared/embeddedLlm/parseTemplateToolCalls';
import type {
  EmbeddedGemmaWorkerProfile,
  EmbeddedLlmWorkerRequest,
  EmbeddedLlmWorkerResponse,
} from './workerProtocol';

type ProgressInfo = {
  status?: string;
  loaded?: number;
  total?: number;
  file?: string;
  name?: string;
};

let generator: TextGenerationPipeline | null = null;
let loadPromise: Promise<TextGenerationPipeline> | null = null;
let loadedProfile: EmbeddedGemmaWorkerProfile | null = null;

function post(message: EmbeddedLlmWorkerResponse): void {
  parentPort?.postMessage(message);
}

async function ensureGenerator(
  cacheDir: string,
  profile: EmbeddedGemmaWorkerProfile,
  requestId: string,
): Promise<TextGenerationPipeline> {
  if (generator && loadedProfile?.modelId === profile.modelId) return generator;
  if (loadPromise && loadedProfile?.modelId === profile.modelId) return loadPromise;

  generator = null;
  loadPromise = (async () => {
    env.cacheDir = cacheDir;
    env.allowLocalModels = true;

    const progress_callback = (info: ProgressInfo) => {
      if (info.status === 'progress_total' && info.loaded != null && info.total != null) {
        post({
          id: requestId,
          type: 'progress',
          label: info.file ?? info.name ?? 'Loading Gemma model…',
          done: info.loaded,
          total: info.total,
        });
      }
    };

    const instance = await pipeline('text-generation', profile.modelId, {
      dtype: profile.dtype as 'q4',
      device: profile.device,
      cache_dir: cacheDir,
      progress_callback,
      session_options: {
        intraOpNumThreads: profile.intraOpNumThreads,
        interOpNumThreads: 1,
      },
    });
    generator = instance;
    loadedProfile = profile;
    return instance;
  })();

  return loadPromise;
}

parentPort?.on('message', (raw: EmbeddedLlmWorkerRequest) => {
  void (async () => {
    try {
      if (raw.type === 'init') {
        const gen = await ensureGenerator(raw.cacheDir, raw.profile, raw.id);
        try {
          await gen([{ role: 'user', content: 'hi' }] as Parameters<typeof gen>[0], {
            max_new_tokens: 1,
            do_sample: false,
          });
        } catch {
          // warmup is best-effort
        }
        post({ id: raw.id, type: 'ready' });
        return;
      }

      if (raw.type === 'complete') {
        if (!generator || !loadedProfile) {
          throw new Error('Gemma worker is not initialized');
        }
        const pipelineMessages = toPipelineChatMessages(raw.messages);
        const output = await generator(pipelineMessages as Parameters<typeof generator>[0], {
          tools: raw.tools,
          max_new_tokens: raw.maxNewTokens,
          do_sample: false,
        });
        const parsed = parsePipelineGenerationOutput(output);
        post({
          id: raw.id,
          type: 'complete',
          content: parsed.content,
          toolCalls: parsed.toolCalls,
        });
      }
    } catch (err) {
      post({
        id: raw.id,
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  })();
});
