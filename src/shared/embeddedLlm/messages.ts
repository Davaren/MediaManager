export interface PipelineToolCall {
  id: string;
  type: 'function';
  function: {
    name: string;
    arguments: string;
  };
}

export interface PipelineChatMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string;
  tool_calls?: PipelineToolCall[];
  tool_call_id?: string;
}

/** Minimal conversation shape shared by remote and embedded agent loops. */
export interface AgentConversationTurn {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content?: string | null;
  tool_calls?: PipelineToolCall[];
  tool_call_id?: string;
}

export function toPipelineChatMessages(
  conversation: AgentConversationTurn[],
): PipelineChatMessage[] {
  const out: PipelineChatMessage[] = [];
  for (const m of conversation) {
    if (m.role === 'tool') {
      out.push({
        role: 'tool',
        content: m.content ?? '',
        tool_call_id: m.tool_call_id,
      });
      continue;
    }
    if (m.role === 'assistant') {
      const msg: PipelineChatMessage = {
        role: 'assistant',
        content: m.content ?? '',
      };
      if (m.tool_calls?.length) msg.tool_calls = m.tool_calls;
      out.push(msg);
      continue;
    }
    if (m.role === 'system' || m.role === 'user') {
      out.push({ role: m.role, content: m.content ?? '' });
    }
  }
  return out;
}
