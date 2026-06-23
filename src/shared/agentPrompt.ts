import type { AgentToolId } from './agentTools';
import { personNamesFromIds } from './assistantSearch';
import type {
  AiSettings,
  AssistantScreenContext,
  AssistantSessionState,
  ManagedLocation,
  PersonWithStats,
} from './types';
import { DEFAULT_AGENT_PROMPT } from './types';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
} from './generationReference';

const LLM_PEOPLE_CAP = 20;

const ASSISTANT_LLM_RULES = [
  'Call the single tool provided when the user needs library data or actions.',
  'For "photos of [person]" use queryLibrary with personNames — no date unless asked.',
  'personMatch all = same photo; any = union. Comma lists imply all.',
  'mappedPeopleCount filters exact assigned people count; alone → 1.',
  'minRating/maxRating use metadata stars (1–5). tagMatch any for OR tags.',
  'captionSearch matches caption/notes; combine with captionTagOr for caption OR tag.',
  'Activity phrases (smiling, playing) → search string; require AI captions.',
  'When the user asks how many without browsing, use queryLibrary mode count.',
  'For image/video creation use generateMedia with kind image or video.',
  'generateMedia image: up to 6 selected library photos plus person avatar on IP-Adapter (or 7 photos without person/avatar). Full-frame photos use edit slots 1–3; portrait crops use IP slots 1–4 (avatar always on IP slot 1 when available). If too many photos are selected, ask the user to narrow selection.',
  'Use personNames from Known people only.',
  'When refining a prior search, keep prior filters from Assistant session.',
  'NSFW content = photos tagged nsfw. Use hideNsfw to exclude them or nsfwOnly to show only tagged items.',
  'For "most recent N" or "show me N photos", use queryLibrary with limit and sort date-desc.',
  'Do not list raw photo ids in replies unless the user asks.',
];

export function resolveAgentPrompt(userPrompt?: string): string {
  const trimmed = userPrompt?.trim();
  return trimmed || DEFAULT_AGENT_PROMPT;
}

export function buildSlimPeopleIndex(people: PersonWithStats[]): string {
  const slice = [...people]
    .sort((a, b) => b.photoCount - a.photoCount)
    .slice(0, LLM_PEOPLE_CAP);
  if (slice.length === 0) return 'No named people yet.';
  return slice.map((p) => `- ${p.name}`).join('\n');
}

export function buildLocationsIndex(locations: ManagedLocation[]): string {
  if (locations.length === 0) return 'No mounted locations.';
  return locations
    .map((l) => `- ${l.label || l.path} (id: ${l.id})`)
    .join('\n');
}

function formatDateMs(ms: number): string {
  const d = new Date(ms);
  if (Number.isNaN(d.getTime())) return String(ms);
  return d.toISOString().slice(0, 10);
}

export function buildSessionMemorySection(
  session: AssistantSessionState,
  people: PersonWithStats[],
): string {
  const lines: string[] = [];
  if (session.lastUserIntent) lines.push(`Last intent: ${session.lastUserIntent}`);
  if (session.lastSearchFilters) {
    const f = session.lastSearchFilters;
    const parts: string[] = [];
    if (f.personIds?.length) {
      parts.push(`people: ${personNamesFromIds(f.personIds, people).join(', ')}`);
    }
    if (f.search) parts.push(`search: "${f.search}"`);
    if (f.kind && f.kind !== 'all') parts.push(`kind: ${f.kind}`);
    if (f.hideNsfw) parts.push('hideNsfw');
    if (f.nsfwOnly) parts.push('nsfwOnly');
    if (f.limit) parts.push(`limit: ${f.limit}`);
    if (parts.length > 0) lines.push(`Active search filters: ${parts.join('; ')}`);
  }
  if (session.lastResultCount !== undefined) {
    lines.push(`Last result count: ${session.lastResultCount}`);
  }
  if (lines.length === 0) return '';
  return `

Assistant session:
${lines.map((l) => `- ${l}`).join('\n')}`;
}

export function buildContextSection(context: AssistantScreenContext): string {
  const lines: string[] = [`Screen: ${context.screenLabel} (${context.screen})`];
  if (context.locationId) {
    lines.push(`Location scope: ${context.locationLabel ?? context.locationId}`);
  }
  if (context.focusPhotoId) {
    const name = context.focusPhotoName ? ` "${context.focusPhotoName}"` : '';
    lines.push(`Focus photo:${name} (id: ${context.focusPhotoId})`);
  }
  if (context.selectedPhotoIds?.length) {
    const count = context.selectedPhotoIds.length;
    const maxPhotos = context.personId
      ? MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR
      : MAX_SELECTED_REFERENCE_PHOTOS;
    const ids = context.selectedPhotoIds.slice(0, maxPhotos);
    lines.push(`Selected photos (${count}): ${ids.join(', ')}`);
    if (count > maxPhotos) {
      lines.push(
        `Note: generation supports at most ${maxPhotos} reference photos${context.personId ? ' when a person avatar is used' : ''}; ask user to refine selection.`,
      );
    }
  }
  if (context.personId && context.personName) {
    lines.push(`People screen person: ${context.personName} (id: ${context.personId})`);
  }
  if (context.filters?.personName) {
    lines.push(`Person filter: ${context.filters.personName}`);
  }
  return lines.join('\n');
}

export function buildAssistantLlmPrompt(
  ai: AiSettings,
  people: PersonWithStats[],
  locations: ManagedLocation[],
  context?: AssistantScreenContext,
  session?: AssistantSessionState,
  options?: { embedded?: boolean },
): string {
  const behavior = options?.embedded
    ? 'You are a concise library assistant with function calling.'
    : resolveAgentPrompt(ai.agentPrompt);
  const today = new Date().toISOString().slice(0, 10);
  const contextBlock = context
    ? `

Current UI context:
${buildContextSection(context)}`
    : '';
  const sessionBlock = session ? buildSessionMemorySection(session, people) : '';

  return `${behavior}

Today's date: ${today}

Rules:
${ASSISTANT_LLM_RULES.map((r) => `- ${r}`).join('\n')}${sessionBlock}${contextBlock}

Known people:
${buildSlimPeopleIndex(people)}

Mounted locations:
${buildLocationsIndex(locations)}`;
}

export function buildPeopleIndex(people: PersonWithStats[]): string {
  return buildSlimPeopleIndex(people);
}

export function buildEmbeddedPeopleIndex(people: PersonWithStats[]): string {
  return buildSlimPeopleIndex(people);
}

export function buildEmbeddedSessionMemorySection(
  session: AssistantSessionState,
  people: PersonWithStats[],
): string {
  return buildSessionMemorySection(session, people);
}

export function toolHintForLlm(toolId: AgentToolId): string {
  switch (toolId) {
    case 'queryLibrary':
      return 'queryLibrary — search, count, or sample library media';
    case 'describeMedia':
      return 'describeMedia — describe a photo or find similar';
    case 'generateMedia':
      return 'generateMedia — create image or video';
    case 'libraryAction':
      return 'libraryAction — organize, duplicates, or analysis';
    case 'listLibrary':
      return 'listLibrary — list people or locations';
  }
}
