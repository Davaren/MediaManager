import { Worker } from 'worker_threads';
import * as os from 'os';
import type { EmbeddedGemmaProfile } from '../../../../src/shared/embeddedLlm/profiles';
import type { AgentConversationTurn } from '../../../../src/shared/embeddedLlm/messages';
import type { OpenAiFunctionTool } from '../../../../src/shared/agentToolsRegistry';
import type { AgentToolCall, AgentCompletionOutcome } from '../remoteLlmClient';
import { resolveWorkerPath } from '../../workerPath';
import { embeddedGemmaCacheRoot } from './download';
import type {
  EmbeddedGemmaWorkerProfile,
  EmbeddedLlmWorkerRequest,
  EmbeddedLlmWorkerResponse,
} from './workerProtocol';

export type DownloadProgressCallback = (label: string, done: number, total: number) => void;

let worker: Worker | null = null;
let workerReady = false;
let initPromise: Promise<void> | null = null;
let loadedProfileId: string | null = null;
let requestSeq = 0;

interface PendingRequest {
  resolve: (response: EmbeddedLlmWorkerResponse) => void;
  reject: (err: Error) => void;
  onProgress?: DownloadProgressCallback;
}

const pending = new Map<string, PendingRequest>();
const requestQueue: Array<() => void> = [];
let activeRequest = false;

function resolveEmbeddedLlmWorkerPath(): string | null {
  return resolveWorkerPath(['ai', 'embeddedLlm', 'embeddedLlmWorkerThread.js']);
}

function profileToWorker(profile: EmbeddedGemmaProfile): EmbeddedGemmaWorkerProfile {
  const cpuCount = Math.max(1, os.cpus().length);
  return {
    modelId: profile.modelId,
    dtype: profile.dtype,
    device: profile.device,
    maxNewTokens: profile.maxNewTokens,
    maxNewTokensToolCall: profile.maxNewTokensToolCall,
    intraOpNumThreads: Math.min(4, cpuCount),
  };
}

function nextRequestId(): string {
  requestSeq += 1;
  return `embedded-llm-${requestSeq}`;
}

function drainQueue(): void {
  if (activeRequest || requestQueue.length === 0) return;
  const next = requestQueue.shift();
  next?.();
}

function runExclusive<T>(task: () => Promise<T>): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const run = () => {
      activeRequest = true;
      void task()
        .then(resolve, reject)
        .finally(() => {
          activeRequest = false;
          drainQueue();
        });
    };
    if (activeRequest) {
      requestQueue.push(run);
    } else {
      run();
    }
  });
}

function ensureWorkerInstance(): Worker {
  const workerPath = resolveEmbeddedLlmWorkerPath();
  if (!workerPath) {
    throw new Error('Embedded LLM worker is not available');
  }
  if (!worker) {
    worker = new Worker(workerPath);
    worker.on('message', (message: EmbeddedLlmWorkerResponse) => {
      const req = pending.get(message.id);
      if (!req) return;
      if (message.type === 'progress') {
        req.onProgress?.(message.label, message.done, message.total);
        return;
      }
      pending.delete(message.id);
      req.resolve(message);
    });
    worker.on('error', (err) => {
      for (const [id, req] of pending) {
        pending.delete(id);
        req.reject(err);
      }
      workerReady = false;
      initPromise = null;
      void worker?.terminate();
      worker = null;
    });
  }
  return worker;
}

function sendRequest(
  request: EmbeddedLlmWorkerRequest,
  onProgress?: DownloadProgressCallback,
): Promise<EmbeddedLlmWorkerResponse> {
  const w = ensureWorkerInstance();
  return new Promise((resolve, reject) => {
    pending.set(request.id, { resolve, reject, onProgress });
    w.postMessage(request);
  });
}

export function isEmbeddedLlmWorkerAvailable(): boolean {
  return resolveEmbeddedLlmWorkerPath() != null;
}

export async function loadEmbeddedGemmaInWorker(
  profile: EmbeddedGemmaProfile,
  onProgress?: DownloadProgressCallback,
): Promise<void> {
  if (!isEmbeddedLlmWorkerAvailable()) {
    throw new Error('Embedded LLM worker is not available');
  }
  if (workerReady && loadedProfileId === profile.modelId) return;
  if (initPromise && loadedProfileId === profile.modelId) {
    await initPromise;
    return;
  }

  initPromise = runExclusive(async () => {
    const id = nextRequestId();
    const response = await sendRequest(
      {
        id,
        type: 'init',
        cacheDir: embeddedGemmaCacheRoot(),
        profile: profileToWorker(profile),
      },
      onProgress,
    );
    if (response.type === 'error') {
      throw new Error(response.error);
    }
    if (response.type !== 'ready') {
      throw new Error('Unexpected worker response while loading Gemma');
    }
    workerReady = true;
    loadedProfileId = profile.modelId;
  });

  try {
    await initPromise;
  } catch (err) {
    initPromise = null;
    workerReady = false;
    loadedProfileId = null;
    throw err;
  }
}

export async function completeEmbeddedGemmaInWorker(
  profile: EmbeddedGemmaProfile,
  messages: AgentConversationTurn[],
  tools: OpenAiFunctionTool[] | unknown[],
  options?: { maxNewTokens?: number },
): Promise<AgentCompletionOutcome> {
  if (!isEmbeddedLlmWorkerAvailable()) {
    return { ok: false, error: 'Embedded LLM worker is not available' };
  }

  await loadEmbeddedGemmaInWorker(profile);

  const maxNewTokens = options?.maxNewTokens ?? profile.maxNewTokensToolCall;

  return runExclusive(async () => {
    const started = Date.now();
    const id = nextRequestId();
    const response = await sendRequest({
      id,
      type: 'complete',
      messages,
      tools,
      maxNewTokens,
    });

    if (response.type === 'error') {
      return { ok: false, error: response.error };
    }
    if (response.type !== 'complete') {
      return { ok: false, error: 'Unexpected worker response during generation' };
    }

    console.info(`[embedded] completeMs=${Date.now() - started} tokensCap=${maxNewTokens}`);

    const toolCalls: AgentToolCall[] = response.toolCalls.map((tc) => ({
      id: tc.id,
      type: 'function',
      function: {
        name: tc.function.name,
        arguments: tc.function.arguments,
      },
    }));

    return {
      ok: true,
      content: response.content,
      toolCalls,
    };
  });
}

export function terminateEmbeddedLlmWorker(): void {
  for (const [id, req] of pending) {
    pending.delete(id);
    req.reject(new Error('Embedded LLM worker terminated'));
  }
  void worker?.terminate();
  worker = null;
  workerReady = false;
  initPromise = null;
  loadedProfileId = null;
}
