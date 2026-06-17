import { enabledAgentTools } from './agentTools';
import type { AgentToolId } from './agentTools';
import type {
  AiSettings,
  AssistantScreenContext,
  ManagedLocation,
  PersonWithStats,
} from './types';
import { DEFAULT_AGENT_PROMPT } from './types';

const TOOL_SCHEMAS: Record<AgentToolId, string> = {
  searchPhotos: `searchPhotos — find photos matching combined filters
   args: {
     search?: string,
     personNames?: string[],
     personIds?: string[],
     personMatch?: "any"|"all" (default any; use all when user says "X and Y together"),
     tags?: string[] (AND — all tags required),
     date?: string (YYYY-MM-DD),
     dateFrom?: string, dateTo?: string,
     year?: number, month?: number (1–12, with year),
     kind?: "all"|"photo"|"video"|"audio",
     hasFaces?: boolean,
     locationIds?: string[],
     sort?: "date-desc"|"date-asc"|"name",
     limit?: number (default 50, max 200)
   }`,
  searchPhotosByDate: `searchPhotosByDate — deprecated alias; use searchPhotos with date fields`,
  findSimilar: `findSimilar — find visually similar photos
   args: { photoId: string, threshold?: number (0-16, default 3) }`,
  listPeople: `listPeople — list named people (no args)`,
  listLocations: `listLocations — list mounted folders (no args)`,
  describePhoto: `describePhoto — AI caption, tags, faces for one photo
   args: { photoId: string }`,
  planOrganize: `planOrganize — preview folder organization (no file moves)
   args: {
     locationIds: string[],
     pattern?: "year"|"year-month"|"year-month-day"|"type",
     cleanupEmptyDirs?: boolean
   }`,
  startDuplicateScan: `startDuplicateScan — start background duplicate scan (requires user confirm)
   args: {
     locationIds: string[],
     includeSimilar?: boolean,
     threshold?: number (0-16, default 8)
   }`,
  startAnalysis: `startAnalysis — start background AI analysis (requires user confirm)
   args: {
     locationIds?: string[],
     photoIds?: string[],
     facesOnly?: boolean,
     force?: boolean
   }`,
  applyOrganize: `applyOrganize — apply a previously previewed organize plan (requires user confirm; use after planOrganize)`,
  reply: `reply — plain text when no tool fits
   args: { message: string }`,
};

const TOOL_ROUTING_RULES = [
  'Use searchPhotos for all photo searches including date, people, tags, and text.',
  'When the user names multiple people with "and" (e.g. Darren and Tammara), use personMatch: "all".',
  'When the user says "or" between people, use personMatch: "any".',
  'For "last year", "this year", etc., compute year from Today\'s date below.',
  'Tags listed together require ALL tags (AND).',
  'Use personNames or personIds from the Known people list.',
  'Use planOrganize before suggesting applyOrganize.',
  'For startDuplicateScan and startAnalysis, explain scope; the app will ask the user to confirm.',
  'If the user greets you or asks what you can do, use tool "reply".',
];

export function resolveAgentPrompt(userPrompt?: string): string {
  const trimmed = userPrompt?.trim();
  return trimmed || DEFAULT_AGENT_PROMPT;
}

export function buildPeopleIndex(people: PersonWithStats[]): string {
  const slice = people.slice(0, 200);
  if (slice.length === 0) return 'No named people yet.';
  return slice.map((p) => `- ${p.name} (id: ${p.id}, ${p.photoCount} photos)`).join('\n');
}

export function buildLocationsIndex(locations: ManagedLocation[]): string {
  if (locations.length === 0) return 'No mounted locations.';
  return locations
    .map((l) => `- ${l.label || l.path} (id: ${l.id}, kind: ${l.kind ?? 'folder'})`)
    .join('\n');
}

const CONTEXT_ROUTING_RULES = [
  'When the user says "this photo", "this image", or "describe this", use focusPhotoId with describePhoto or findSimilar.',
  'When they say "selected" or "these photos", use selectedPhotoIds (e.g. startAnalysis with photoIds).',
  'When the UI is scoped to a single location, default searchPhotos and searchPhotosByDate to that location unless the user asks for all locations.',
  'Do not assume context ids are still valid if the user explicitly names a different photo or location.',
];

function formatDateMs(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(ms);
  return d.toISOString().slice(0, 10);
}

export function buildContextSection(context: AssistantScreenContext): string {
  const lines: string[] = [
    `Screen: ${context.screenLabel} (${context.screen})`,
  ];

  if (context.locationId) {
    lines.push(`Location scope: ${context.locationLabel ?? context.locationId} (id: ${context.locationId})`);
  }

  if (context.filters) {
    const filterParts: string[] = [];
    if (context.filters.search) filterParts.push(`search="${context.filters.search}"`);
    if (context.filters.personIds?.length) {
      const names = context.filters.personNames?.join(', ') ?? context.filters.personIds.join(', ');
      const match = context.filters.personMatch === 'all' ? 'all' : 'any';
      filterParts.push(`people (${match}): ${names}`);
    } else if (context.filters.personName) {
      filterParts.push(`person=${context.filters.personName} (id: ${context.filters.personId})`);
    }
    if (context.filters.tags?.length) {
      filterParts.push(`tags=${context.filters.tags.join(' + ')}`);
    } else if (context.filters.tag) {
      filterParts.push(`tag=${context.filters.tag}`);
    }
    if (context.filters.hasFaces) filterParts.push('has faces');
    if (context.filters.kind && context.filters.kind !== 'all') {
      filterParts.push(`kind=${context.filters.kind}`);
    }
    if (context.filters.dateFromMs != null || context.filters.dateToMs != null) {
      const from = context.filters.dateFromMs != null ? formatDateMs(context.filters.dateFromMs) : '…';
      const to = context.filters.dateToMs != null ? formatDateMs(context.filters.dateToMs) : '…';
      filterParts.push(`date=${from} to ${to}`);
    }
    if (filterParts.length > 0) lines.push(`Active filters: ${filterParts.join(', ')}`);
  }

  if (context.focusPhotoId) {
    const name = context.focusPhotoName ? ` "${context.focusPhotoName}"` : '';
    lines.push(`Focus photo:${name} (id: ${context.focusPhotoId})`);
  }

  if (context.selectedPhotoIds?.length) {
    const extra =
      context.selectedPhotoIds.length >= 20 ? ' (list truncated to 20)' : '';
    lines.push(
      `Selected photos (${context.selectedPhotoIds.length})${extra}: ${context.selectedPhotoIds.join(', ')}`,
    );
  }

  if (context.similarToPhotoId) {
    lines.push(`Similar-search anchor photo id: ${context.similarToPhotoId}`);
  }

  if (context.personId) {
    lines.push(`Person detail: ${context.personName ?? 'unknown'} (id: ${context.personId})`);
  }

  if (context.peopleTab && context.peopleTab !== 'people') {
    lines.push(`People tab: ${context.peopleTab}`);
  }

  if (context.tool) {
    lines.push(`Active tool: ${context.tool}`);
  }

  if (context.settingsSection) {
    lines.push(`Settings section: ${context.settingsSection}`);
  }

  if (context.phoneCategory) {
    lines.push(`Phone category: ${context.phoneCategory}`);
    if (context.phoneChatId != null) lines.push(`Phone chat id: ${context.phoneChatId}`);
    if (context.phoneItemId) lines.push(`Phone item id: ${context.phoneItemId}`);
  }

  return lines.join('\n');
}

export function buildSystemPrompt(
  ai: AiSettings,
  people: PersonWithStats[],
  locations: ManagedLocation[],
  context?: AssistantScreenContext,
): string {
  const behavior = resolveAgentPrompt(ai.agentPrompt);
  const tools = enabledAgentTools(ai).filter((t) => t.id !== 'searchPhotosByDate');
  const toolLines = tools
    .map((t, i) => `${i + 1}. ${TOOL_SCHEMAS[t.id]}`)
    .join('\n');

  const today = new Date().toISOString().slice(0, 10);

  const contextBlock = context
    ? `

Current UI context:
${buildContextSection(context)}

Context rules:
${CONTEXT_ROUTING_RULES.map((r) => `- ${r}`).join('\n')}`
    : '';

  return `${behavior}

Today's date: ${today}

You have these tools. Respond with ONLY a JSON object (no markdown fences) in this shape:
{"tool":"<name>","args":{...}}

Tools:
${toolLines}

Tool routing:
${TOOL_ROUTING_RULES.map((r) => `- ${r}`).join('\n')}${contextBlock}

Known people:
${buildPeopleIndex(people)}

Mounted locations:
${buildLocationsIndex(locations)}`;
}
