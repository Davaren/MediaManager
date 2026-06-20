import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodType } from 'zod';
import {
  AGENT_TOOL_CATALOG,
  type AgentToolId,
  enabledAgentTools,
  isAgentToolEnabled,
} from './agentTools';
import { isAiCapabilityEnabled } from './aiCapabilities';
import {
  coerceAgentToolArgs,
  describeMediaArgsSchema,
  generateMediaArgsSchema,
  libraryActionArgsSchema,
  listLibraryArgsSchema,
  queryLibraryArgsSchema,
} from './agentSchemas';
import type { AiSettings } from './types';

export interface OpenAiFunctionTool {
  type: 'function';
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

const TOOL_SCHEMAS: Record<AgentToolId, ZodType> = {
  queryLibrary: queryLibraryArgsSchema,
  describeMedia: describeMediaArgsSchema,
  generateMedia: generateMediaArgsSchema,
  libraryAction: libraryActionArgsSchema,
  listLibrary: listLibraryArgsSchema,
};

const TERMINAL_TOOLS = new Set<AgentToolId>(['generateMedia']);

const LEGACY_TOOL_NAMES: Record<string, AgentToolId> = {
  searchPhotos: 'queryLibrary',
  requestPhotos: 'queryLibrary',
  searchPhotosByDate: 'queryLibrary',
  findSimilar: 'describeMedia',
  describePhoto: 'describeMedia',
  listPeople: 'listLibrary',
  listLocations: 'listLibrary',
  generateImage: 'generateMedia',
  generateVideo: 'generateMedia',
  planOrganize: 'libraryAction',
  startDuplicateScan: 'libraryAction',
  startAnalysis: 'libraryAction',
  applyOrganize: 'libraryAction',
  reply: 'queryLibrary',
};

const schemaCache = new Map<AgentToolId, Record<string, unknown>>();

export function getToolSchema(toolId: AgentToolId): ZodType | undefined {
  return TOOL_SCHEMAS[toolId];
}

export function validateToolArgs(
  toolId: AgentToolId,
  args: unknown,
): { ok: true; args: Record<string, unknown> } | { ok: false; error: string } {
  const schema = TOOL_SCHEMAS[toolId];
  if (!schema) return { ok: false, error: `Unknown tool "${toolId}"` };
  const normalized = coerceAgentToolArgs(args);
  const parsed = schema.safeParse(normalized);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => i.message).join('; ');
    return { ok: false, error: `Invalid arguments for ${toolId}: ${msg}` };
  }
  return { ok: true, args: parsed.data as Record<string, unknown> };
}

export function isTerminalTool(toolId: AgentToolId): boolean {
  return TERMINAL_TOOLS.has(toolId);
}

export function shouldStopAfterResponse(response: {
  disambiguation?: unknown;
  pendingAction?: unknown;
}): boolean {
  return Boolean(response.disambiguation || response.pendingAction);
}

function zodParameters(schema: ZodType): Record<string, unknown> {
  const json = zodToJsonSchema(schema as never, { $refStrategy: 'none' }) as Record<string, unknown>;
  delete json.$schema;
  return json;
}

function cachedParameters(toolId: AgentToolId): Record<string, unknown> {
  let cached = schemaCache.get(toolId);
  if (!cached) {
    cached = zodParameters(TOOL_SCHEMAS[toolId]);
    schemaCache.set(toolId, cached);
  }
  return cached;
}

function toolDef(toolId: AgentToolId, ai: AiSettings): OpenAiFunctionTool | null {
  if (!isAgentToolEnabled(ai, toolId)) return null;
  if (toolId === 'generateMedia') {
    const image = isAiCapabilityEnabled(ai, 'imageGeneration');
    const video = isAiCapabilityEnabled(ai, 'videoGeneration');
    if (!image && !video) return null;
  }
  const def = AGENT_TOOL_CATALOG.find((t) => t.id === toolId);
  if (!def) return null;
  return {
    type: 'function',
    function: {
      name: def.id,
      description: def.description,
      parameters: cachedParameters(toolId),
    },
  };
}

export function buildOpenAiToolForId(toolId: AgentToolId, ai: AiSettings): OpenAiFunctionTool | null {
  return toolDef(toolId, ai);
}

export function buildOpenAiTools(ai: AiSettings): OpenAiFunctionTool[] {
  return enabledAgentTools(ai)
    .map((t) => toolDef(t.id, ai))
    .filter((t): t is OpenAiFunctionTool => t !== null);
}

export function buildEmbeddedOpenAiTools(ai: AiSettings): OpenAiFunctionTool[] {
  return buildOpenAiTools(ai);
}

export function toolIdFromName(name: string): AgentToolId | null {
  if (name in TOOL_SCHEMAS) return name as AgentToolId;
  return LEGACY_TOOL_NAMES[name] ?? null;
}
