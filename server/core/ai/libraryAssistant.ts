import type {
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  AiSettings,
  KindFilter,
  ManagedLocation,
  PersonWithStats,
  PhotosQueryOptions,
  SortMode,
} from '../../../src/shared/types';
import { parseAgentDateRangeArgs } from '../../../src/shared/dateRangeQuery';
import { normalizeAiSettings } from './aiSettingsMigration';
import { completeAgentText, type AgentTextMessage } from './remoteLlmClient';
import { agentSemaphore } from '../semaphore';
import { buildSystemPrompt } from './agentTools/prompt';
import { executeTool, confirmPendingAction, type LibraryAssistantDeps } from './agentTools/execute';

export type { LibraryAssistantDeps } from './agentTools/execute';

interface ToolCall {
  tool: string;
  args: Record<string, unknown>;
}

export function parseToolCall(text: string): ToolCall | null {
  const trimmed = text.trim();
  const jsonMatch = trimmed.match(/\{[\s\S]*\}/);
  if (!jsonMatch) return null;
  try {
    const parsed = JSON.parse(jsonMatch[0]) as ToolCall;
    if (typeof parsed.tool === 'string' && parsed.args && typeof parsed.args === 'object') {
      return parsed;
    }
  } catch {
    return null;
  }
  return null;
}

function resolvePersonIds(names: string[], people: PersonWithStats[]): string[] {
  const ids: string[] = [];
  for (const name of names) {
    const q = name.trim().toLowerCase();
    if (!q) continue;
    const match =
      people.find((p) => p.name.toLowerCase() === q) ??
      people.find((p) => p.name.toLowerCase().includes(q));
    if (match) ids.push(match.id);
  }
  return [...new Set(ids)];
}

function stringArray(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((v): v is string => typeof v === 'string' && v.trim().length > 0);
}

function validLocationIds(
  args: Record<string, unknown>,
  locations: ManagedLocation[],
  scopeLocationIds?: string[],
): string[] | undefined {
  const fromArgs = stringArray(args.locationIds);
  if (fromArgs.length > 0) {
    const known = new Set(locations.map((l) => l.id));
    const valid = fromArgs.filter((id) => known.has(id));
    return valid.length > 0 ? valid : undefined;
  }
  return scopeLocationIds?.length ? scopeLocationIds : undefined;
}

function parsePersonMatch(value: unknown): 'any' | 'all' | undefined {
  if (value === 'all' || value === 'any') return value;
  return undefined;
}

function parseSort(value: unknown): SortMode | undefined {
  if (value === 'date-desc' || value === 'date-asc' || value === 'name') return value;
  return undefined;
}

export function buildSearchOptionsFromToolArgs(
  args: Record<string, unknown>,
  people: PersonWithStats[],
  scopeLocationIds?: string[],
  locations: ManagedLocation[] = [],
): PhotosQueryOptions | { error: string } {
  const options: PhotosQueryOptions = { limit: 50 };

  if (typeof args.search === 'string' && args.search.trim()) {
    options.search = args.search.trim();
  }

  const personNames = Array.isArray(args.personNames)
    ? args.personNames.filter((n): n is string => typeof n === 'string')
    : [];
  const fromNames = resolvePersonIds(personNames, people);
  const fromIds = stringArray(args.personIds);
  const personIds = [...new Set([...fromIds, ...fromNames])];
  if (personIds.length > 0) options.personIds = personIds;

  const personMatch = parsePersonMatch(args.personMatch);
  if (personMatch) options.personMatch = personMatch;
  else if (personIds.length > 1) options.personMatch = 'any';

  if (Array.isArray(args.tags)) {
    options.tags = args.tags
      .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
      .map((t) => t.trim());
  }

  if (typeof args.kind === 'string') {
    const k = args.kind as KindFilter;
    if (['all', 'photo', 'video', 'audio'].includes(k)) options.kind = k;
  }

  if (args.hasFaces === true) options.hasFaces = true;

  const dateResult = parseAgentDateRangeArgs(args);
  if ('error' in dateResult) {
    const hasDateArg =
      args.date !== undefined ||
      args.dateFrom !== undefined ||
      args.dateTo !== undefined ||
      args.year !== undefined ||
      args.month !== undefined;
    if (hasDateArg) return dateResult;
  } else if (dateResult.dateFromMs !== undefined || dateResult.dateToMs !== undefined) {
    options.dateFromMs = dateResult.dateFromMs;
    options.dateToMs = dateResult.dateToMs;
    if (!options.sort) options.sort = 'date-desc';
  }

  const sort = parseSort(args.sort);
  if (sort) options.sort = sort;

  if (typeof args.limit === 'number' && args.limit > 0) {
    options.limit = Math.min(200, Math.floor(args.limit));
  }

  const locationIds = validLocationIds(args, locations, scopeLocationIds);
  if (locationIds?.length) options.locationIds = locationIds;

  return options;
}

export async function runLibraryAssistantTurn(
  request: AssistantChatRequest,
  settings: AiSettings,
  deps: LibraryAssistantDeps,
): Promise<AssistantChatResponse> {
  const ai = normalizeAiSettings(settings);
  if (ai.agentProvider !== 'remote') {
    throw new Error('Library Assistant is disabled. Enable it in Settings → AI.');
  }
  if (!ai.remoteLlmAgentModel?.trim()) {
    throw new Error('Agent model is required. Set it in Settings → AI.');
  }

  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
  if (!lastUser?.content.trim()) {
    throw new Error('Message is required');
  }

  const people = deps.listPeople();
  const locations = deps.getLocations();
  const systemContent = buildSystemPrompt(ai, people, locations, request.context);

  const llmMessages: AgentTextMessage[] = [
    { role: 'system', content: systemContent },
    ...request.messages.map((m) => ({
      role: m.role as 'user' | 'assistant',
      content: m.content,
    })),
  ];

  return agentSemaphore.acquire(async () => {
    const raw = await completeAgentText(llmMessages, ai);
    if (!raw) {
      throw new Error('Agent model did not respond. Check the model name and Ollama/server status.');
    }

    const toolCall = parseToolCall(raw);
    if (!toolCall) {
      return { reply: raw.trim() };
    }

    return executeTool(
      toolCall,
      ai,
      deps,
      lastUser.content,
      request.scopeLocationIds,
    );
  });
}

export async function confirmAssistantAction(
  request: AssistantConfirmRequest,
  settings: AiSettings,
  deps: LibraryAssistantDeps,
): Promise<AssistantConfirmResponse> {
  const ai = normalizeAiSettings(settings);
  if (ai.agentProvider !== 'remote') {
    throw new Error('Library Assistant is disabled. Enable it in Settings → AI.');
  }
  if (!request.actionId?.trim()) {
    throw new Error('actionId is required');
  }

  const result = await confirmPendingAction(request.actionId.trim(), ai, deps);
  return { ok: true, reply: result.reply };
}
