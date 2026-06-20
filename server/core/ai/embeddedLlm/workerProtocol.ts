import type { AgentConversationTurn } from '../../../../src/shared/embeddedLlm/messages';
import type { PipelineToolCall } from '../../../../src/shared/embeddedLlm/messages';

export interface EmbeddedGemmaWorkerProfile {
  modelId: string;
  dtype: string;
  device: 'cpu' | 'webgpu' | 'wasm';
  maxNewTokens: number;
  maxNewTokensToolCall: number;
  intraOpNumThreads: number;
}

export type EmbeddedLlmWorkerRequest =
  | {
      id: string;
      type: 'init';
      cacheDir: string;
      profile: EmbeddedGemmaWorkerProfile;
    }
  | {
      id: string;
      type: 'complete';
      messages: AgentConversationTurn[];
      tools: unknown[];
      maxNewTokens: number;
    };

export type EmbeddedLlmWorkerResponse =
  | { id: string; type: 'ready' }
  | {
      id: string;
      type: 'progress';
      label: string;
      done: number;
      total: number;
    }
  | {
      id: string;
      type: 'complete';
      content: string | null;
      toolCalls: PipelineToolCall[];
    }
  | { id: string; type: 'error'; error: string };
