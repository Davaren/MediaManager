import { pipeline, env, type TextGenerationPipeline } from '@huggingface/transformers';
import { toPipelineChatMessages } from '../../shared/embeddedLlm/messages';
import { parsePipelineGenerationOutput } from '../../shared/embeddedLlm/parseTemplateToolCalls';
import { resolveEmbeddedGemmaProfile } from '../../shared/embeddedLlm/profiles';

type WorkerRequest =
  | { type: 'load'; cacheDir: string }
  | {
      type: 'complete';
      messages: Parameters<typeof toPipelineChatMessages>[0];
      tools: unknown[];
      maxNewTokens?: number;
    };

type WorkerResponse =
  | { type: 'ready' }
  | { type: 'complete'; content: string | null; toolCalls: ReturnType<typeof parsePipelineGenerationOutput>['toolCalls'] }
  | { type: 'error'; error: string };

let generator: TextGenerationPipeline | null = null;
let loadPromise: Promise<TextGenerationPipeline> | null = null;

async function ensureGenerator(cacheDir: string): Promise<TextGenerationPipeline> {
  if (generator) return generator;
  if (loadPromise) return loadPromise;
  const profile = resolveEmbeddedGemmaProfile(true);
  loadPromise = (async () => {
    env.cacheDir = cacheDir;
    env.allowLocalModels = true;
    const device = profile.device === 'webgpu' && typeof navigator !== 'undefined' && 'gpu' in navigator
      ? 'webgpu'
      : 'wasm';
    const instance = await pipeline('text-generation', profile.modelId, {
      dtype: profile.dtype,
      device,
    });
    generator = instance;
    return instance;
  })();
  return loadPromise;
}

self.onmessage = async (event: MessageEvent<WorkerRequest>) => {
  const msg = event.data;
  try {
    if (msg.type === 'load') {
      await ensureGenerator(msg.cacheDir);
      (self as unknown as Worker).postMessage({ type: 'ready' } satisfies WorkerResponse);
      return;
    }
    if (msg.type === 'complete') {
      if (!generator) {
        throw new Error('Gemma worker not loaded');
      }
      const profile = resolveEmbeddedGemmaProfile(true);
      const pipelineMessages = toPipelineChatMessages(msg.messages);
      const output = await generator(pipelineMessages, {
        tools: msg.tools,
        max_new_tokens: msg.maxNewTokens ?? profile.maxNewTokens,
        do_sample: false,
      });
      const parsed = parsePipelineGenerationOutput(output);
      (self as unknown as Worker).postMessage({
        type: 'complete',
        content: parsed.content,
        toolCalls: parsed.toolCalls,
      } satisfies WorkerResponse);
    }
  } catch (err) {
    (self as unknown as Worker).postMessage({
      type: 'error',
      error: err instanceof Error ? err.message : String(err),
    } satisfies WorkerResponse);
  }
};
