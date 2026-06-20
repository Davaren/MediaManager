import type { AgentConversationTurn } from '../../shared/embeddedLlm/messages';
import type { OpenAiFunctionTool } from '../../shared/agentToolsRegistry';
import type { AgentCompletionOutcome } from '../../shared/embeddedLlm/types';

let worker: Worker | null = null;
let workerReady = false;
let loadPromise: Promise<void> | null = null;

function getCacheDir(): string {
  return 'embedded-gemma-cache';
}

async function ensureWorker(): Promise<Worker> {
  if (worker && workerReady) return worker;
  if (loadPromise) {
    await loadPromise;
    return worker!;
  }
  loadPromise = new Promise<void>((resolve, reject) => {
    worker = new Worker(new URL('./gemmaWorker.ts', import.meta.url), { type: 'module' });
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type: string; error?: string };
      if (data.type === 'ready') {
        workerReady = true;
        worker?.removeEventListener('message', onMessage);
        resolve();
      } else if (data.type === 'error') {
        worker?.removeEventListener('message', onMessage);
        reject(new Error(data.error ?? 'Worker load failed'));
      }
    };
    worker.addEventListener('message', onMessage);
    worker.postMessage({ type: 'load', cacheDir: getCacheDir() });
  });
  await loadPromise;
  return worker!;
}

export async function completeEmbeddedViaWorker(
  messages: AgentConversationTurn[],
  tools: OpenAiFunctionTool[],
): Promise<AgentCompletionOutcome> {
  try {
    const w = await ensureWorker();
    return await new Promise<AgentCompletionOutcome>((resolve) => {
      const onMessage = (event: MessageEvent) => {
        const data = event.data as {
          type: string;
          content?: string | null;
          toolCalls?: Array<{
            id: string;
            type: 'function';
            function: { name: string; arguments: string };
          }>;
          error?: string;
        };
        if (data.type === 'complete') {
          w.removeEventListener('message', onMessage);
          resolve({
            ok: true,
            content: data.content ?? null,
            toolCalls: (data.toolCalls ?? []).map((tc) => ({
              id: tc.id,
              type: 'function' as const,
              function: tc.function,
            })),
          });
        } else if (data.type === 'error') {
          w.removeEventListener('message', onMessage);
          resolve({ ok: false, error: data.error ?? 'Embedded generation failed' });
        }
      };
      w.addEventListener('message', onMessage);
      w.postMessage({ type: 'complete', messages, tools });
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function preloadEmbeddedWorker(): Promise<{ ok: boolean; error?: string }> {
  try {
    await ensureWorker();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
}
