import type { PipelineToolCall } from './messages';

export interface ParsedAgentTurn {
  content: string | null;
  toolCalls: PipelineToolCall[];
}

function parseToolCallArgs(raw: unknown): string {
  if (typeof raw === 'string') return raw;
  if (raw && typeof raw === 'object') return JSON.stringify(raw);
  return '{}';
}

function toolCallsFromMessage(message: unknown): PipelineToolCall[] {
  if (!message || typeof message !== 'object') return [];
  const raw = (message as { tool_calls?: unknown }).tool_calls;
  if (!Array.isArray(raw)) return [];
  const calls: PipelineToolCall[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const tc = item as {
      id?: string;
      type?: string;
      function?: { name?: string; arguments?: unknown };
    };
    if (tc.type !== 'function' || !tc.function?.name) continue;
    calls.push({
      id: tc.id ?? `call_${calls.length}`,
      type: 'function',
      function: {
        name: tc.function.name,
        arguments: parseToolCallArgs(tc.function.arguments),
      },
    });
  }
  return calls;
}

/** Fallback when the model emits our legacy JSON tool envelope in plain text. */
export function parseToolCallFromText(text: string): { tool: string; args: Record<string, unknown> } | null {
  const trimmed = text.trim();
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as { tool?: string; args?: unknown };
    if (typeof parsed.tool === 'string' && parsed.args && typeof parsed.args === 'object') {
      return { tool: parsed.tool, args: parsed.args as Record<string, unknown> };
    }
  } catch {
    return null;
  }
  return null;
}

function toolCallsFromLegacyJson(content: string): PipelineToolCall[] {
  const legacy = parseToolCallFromText(content);
  if (!legacy) return [];
  return [
    {
      id: 'call_legacy_0',
      type: 'function',
      function: {
        name: legacy.tool,
        arguments: JSON.stringify(legacy.args),
      },
    },
  ];
}

function lastAssistantMessage(output: unknown): unknown {
  if (!output) return null;
  if (Array.isArray(output)) {
    const first = output[0] as { generated_text?: unknown } | undefined;
    const generated = first?.generated_text;
    if (Array.isArray(generated) && generated.length > 0) {
      return generated[generated.length - 1];
    }
    return first ?? null;
  }
  if (typeof output === 'object' && output !== null && 'generated_text' in output) {
    const generated = (output as { generated_text?: unknown }).generated_text;
    if (Array.isArray(generated) && generated.length > 0) {
      return generated[generated.length - 1];
    }
  }
  return output;
}

export function parsePipelineGenerationOutput(output: unknown): ParsedAgentTurn {
  const message = lastAssistantMessage(output);
  if (!message || typeof message !== 'object') {
    const text = typeof output === 'string' ? output.trim() : '';
    if (!text) return { content: null, toolCalls: [] };
    const legacyCalls = toolCallsFromLegacyJson(text);
    return {
      content: legacyCalls.length ? null : text,
      toolCalls: legacyCalls,
    };
  }

  const contentRaw = (message as { content?: unknown }).content;
  const content =
    typeof contentRaw === 'string'
      ? contentRaw.trim()
      : contentRaw == null
        ? ''
        : String(contentRaw).trim();

  let toolCalls = toolCallsFromMessage(message);
  if (!toolCalls.length && content) {
    toolCalls = toolCallsFromLegacyJson(content);
    if (toolCalls.length) {
      return { content: null, toolCalls };
    }
  }

  return {
    content: content || null,
    toolCalls,
  };
}
