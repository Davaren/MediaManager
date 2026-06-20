import type { PipelineToolCall } from './messages';

export interface AgentCompletionOutcome {
  ok: boolean;
  content?: string | null;
  toolCalls?: PipelineToolCall[];
  error?: string;
}
