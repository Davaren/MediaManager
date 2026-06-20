export {
  buildOpenAiTools,
  isTerminalTool,
  shouldStopAfterResponse,
  toolIdFromName,
  validateToolArgs,
  type OpenAiFunctionTool,
} from '../../../../src/shared/agentToolsRegistry';

import type { AiSettings } from '../../../../src/shared/types';
import { buildOpenAiTools } from '../../../../src/shared/agentToolsRegistry';

/** Schemas for xAI realtime voice session. */
export function buildVoiceToolSchemas(ai: AiSettings): Array<{
  type: 'function';
  name: string;
  description: string;
  parameters: Record<string, unknown>;
}> {
  return buildOpenAiTools(ai).map((t) => ({
    type: 'function' as const,
    name: t.function.name,
    description: t.function.description,
    parameters: t.function.parameters,
  }));
}

export { getToolSchema } from '../../../../src/shared/agentToolsRegistry';
