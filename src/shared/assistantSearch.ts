import type { AgentToolId } from './agentTools';
import { describeDateRange } from './dateRangeQuery';
import {
  extractPersonIdsFromMessage,
  fromPhotosQueryOptions,
  hasActionableSearchState,
  inferMediaKindFromMessage,
  isHideNsfwIntent,
  isNsfwOnlyIntent,
  kindAwareMediaLabel,
  librarySearchStateToToolArgs,
  messageImpliesDateFilter,
  parseBackupSource,
  parseGroupBy,
  parseKindFilter,
  parseLibrarySearchInput,
  personIdsFromMessageSuffix,
  personNamesFromIds,
  resolvePersonNames,
  searchQuerySummaryLabels,
  stripPersonIdMessageSuffix,
  fuzzySuggestPersonNames,
  type PersonResolutionResult,
} from './librarySearch';
import type {
  AssistantChatResponse,
  AssistantSamplePhoto,
  AssistantScreenContext,
  AssistantSearchHistoryEntry,
  AssistantSessionState,
  ManagedLocation,
  PersonWithStats,
  PhotosQueryOptions,
} from './types';

const MAX_SEARCH_HISTORY = 5;

export type { PersonResolutionResult };
export {
  resolvePersonNames,
  fuzzySuggestPersonNames,
  personNamesFromIds,
  stripPersonIdMessageSuffix,
  extractPersonIdsFromMessage,
  inferMediaKindFromMessage,
  isHideNsfwIntent,
  isNsfwOnlyIntent,
  messageImpliesDateFilter,
  parseGroupBy,
  parseBackupSource,
  parseKindFilter,
};

const SEARCH_KEYWORDS =
  /\b(photo|photos|picture|pictures|image|images|video|videos|audio|music|songs?|selfie|selfies|find|search|show|how many|count)\b/i;

const MEDIA_KIND_PHOTO =
  /\b(?:photos?|pictures?|images?|selfies?)\s+(?:of|with|featuring)\b/i;
const MEDIA_KIND_VIDEO =
  /\b(?:videos?)\s+(?:of|with|featuring)\b/i;
const MEDIA_KIND_AUDIO =
  /\b(?:audio|music|songs?)\s+(?:of|from|by|with|featuring)\b/i;

const UNDO_PHRASES =
  /\b(go back|previous search|undo|back to previous|last search)\b/i;

const CLEAR_SESSION_PHRASES = /\b(start over|new search|clear search|reset search)\b/i;

const CLEAR_DATE_PHRASES =
  /\b(all dates|any time|any date|no date|remove date|without date|any year)\b/i;

export function isSearchIntent(message: string, people: PersonWithStats[]): boolean {
  const text = message.trim();
  if (!text) return false;
  if (SEARCH_KEYWORDS.test(text)) return true;
  const lower = text.toLowerCase();
  return people.some((p) => lower.includes(p.name.toLowerCase()));
}

export function isUndoIntent(message: string): boolean {
  return UNDO_PHRASES.test(message.trim());
}

export function isClearSessionIntent(message: string): boolean {
  return CLEAR_SESSION_PHRASES.test(message.trim());
}

export function shouldClearDateFilters(message: string): boolean {
  return CLEAR_DATE_PHRASES.test(message.trim());
}

function hasPersonArgs(args: Record<string, unknown>): boolean {
  const names = Array.isArray(args.personNames) ? args.personNames : [];
  const ids = Array.isArray(args.personIds) ? args.personIds : [];
  return names.length > 0 || ids.length > 0;
}

function inferPersonMatchFromMessage(
  message: string,
  personIdCount: number,
): 'any' | 'all' | undefined {
  if (personIdCount < 2) return undefined;
  const text = message.trim();
  if (!text) return undefined;

  const hasExplicitOr =
    /\b(?:either\s+)?\w[\w\s]*\s+or\s+\w/i.test(text) && !/\bor\s+higher\b/i.test(text);
  if (hasExplicitOr) return 'any';

  if (/\s+and\s+/i.test(text) || /,/.test(text)) return 'all';
  return undefined;
}

export function hasDateSearchArgs(args: Record<string, unknown>): boolean {
  return (
    args.date !== undefined ||
    args.dateFrom !== undefined ||
    args.dateTo !== undefined ||
    args.year !== undefined ||
    args.month !== undefined ||
    (typeof args.relativeDate === 'string' && args.relativeDate.trim().length > 0) ||
    args.dateFromMs !== undefined ||
    args.dateToMs !== undefined
  );
}

/** Pull year / relativeDate from natural-language search messages for fast-path. */
export function enrichFastPathSearchArgs(
  userMessage: string,
  args: Record<string, unknown>,
): Record<string, unknown> {
  const merged = { ...args };
  const yearMatch = userMessage.match(/\b(?:from|in|during)\s+(\d{4})\b/i);
  if (yearMatch && merged.year === undefined) {
    merged.year = Number(yearMatch[1]);
  }
  const relMatch = userMessage.match(
    /\b(?:from|in|during)\s+(last year|this year|last month|this month|past \d+ days?)\b/i,
  );
  if (relMatch && !merged.relativeDate) {
    merged.relativeDate = relMatch[1].toLowerCase();
  }
  return merged;
}

export function hasActionableSearchArgs(args: Record<string, unknown>): boolean {
  const personIds = Array.isArray(args.personIds) ? args.personIds : [];
  const personNames = Array.isArray(args.personNames) ? args.personNames : [];
  const tags = Array.isArray(args.tags) ? args.tags : [];
  if (personIds.length > 0 || personNames.length > 0) return true;
  if (typeof args.search === 'string' && args.search.trim()) return true;
  if (tags.length > 0) return true;
  if (args.hasFaces === true) return true;
  if (args.nsfwOnly === true || args.hideNsfw === true) return true;
  if (hasDateSearchArgs(args)) return true;
  if (typeof args.limit === 'number' && args.limit > 0) return true;
  if (args.kind && args.kind !== 'all') return true;
  return false;
}

function resolvePendingPersonDisambiguation(
  userMessage: string,
  session?: AssistantSessionState,
): string[] | undefined {
  const pending = session?.pendingPersonDisambiguation;
  if (!pending?.options.length) return undefined;

  const fromSuffix = personIdsFromMessageSuffix(userMessage);
  if (fromSuffix?.length) {
    const id = fromSuffix[0];
    if (pending.options.some((o) => o.id === id)) return fromSuffix;
  }

  const text = stripPersonIdMessageSuffix(userMessage).toLowerCase();
  const picked = pending.options.filter((o) => text.includes(o.name.toLowerCase()));
  if (picked.length === 1) return [picked[0].id];
  return undefined;
}

const GENERATION_PREFIX =
  /^(?:create|generate|make|draw|paint|render|produce)\s+(?:an?\s+)?(?:new\s+)?(?:picture|image|photo|drawing|illustration|artwork|portrait|video)\s+(?:of\s+)?/i;

const GENERATION_DATE_MONTH_YEAR =
  /\b(?:from|in|during)\s+(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sep|sept|oct|nov|dec)\s+(\d{4})\b/i;

const GENERATION_DATE_YEAR = /\b(?:from|in|during)\s+(\d{4})\b/i;

const GENERATION_DATE_RELATIVE =
  /\b(?:from|in|during)\s+(last year|this year|last month|this month|last summer|this summer|past \d+ days?|past \d+ months?|summer \d{4})\b/i;

const MONTH_NAME_TO_NUMBER: Record<string, number> = {
  january: 1,
  jan: 1,
  february: 2,
  feb: 2,
  march: 3,
  mar: 3,
  april: 4,
  apr: 4,
  may: 5,
  june: 6,
  jun: 6,
  july: 7,
  jul: 7,
  august: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  october: 10,
  oct: 10,
  november: 11,
  nov: 11,
  december: 12,
  dec: 12,
};

export interface ParsedGenerationRequest {
  personNames?: string[];
  year?: number;
  month?: number;
  relativeDate?: string;
  generationPrompt?: string;
}

function stripGenerationPrefix(message: string): string {
  return message.replace(GENERATION_PREFIX, '').trim();
}

function extractGenerationDateFilter(text: string): {
  year?: number;
  month?: number;
  relativeDate?: string;
  remainder: string;
} {
  let remainder = text;
  let year: number | undefined;
  let month: number | undefined;
  let relativeDate: string | undefined;

  const monthYearMatch = remainder.match(GENERATION_DATE_MONTH_YEAR);
  if (monthYearMatch) {
    const monthName = monthYearMatch[1].toLowerCase();
    const monthNum = MONTH_NAME_TO_NUMBER[monthName];
    const yearNum = Number(monthYearMatch[2]);
    if (monthNum && yearNum >= 1970 && yearNum <= 2100) {
      month = monthNum;
      year = yearNum;
      remainder = remainder.replace(monthYearMatch[0], ' ').replace(/\s+/g, ' ').trim();
      return { year, month, remainder };
    }
  }

  const relativeMatch = remainder.match(GENERATION_DATE_RELATIVE);
  if (relativeMatch) {
    relativeDate = relativeMatch[1].toLowerCase();
    remainder = remainder.replace(relativeMatch[0], ' ').replace(/\s+/g, ' ').trim();
    return { relativeDate, remainder };
  }

  const yearMatch = remainder.match(GENERATION_DATE_YEAR);
  if (yearMatch) {
    const yearNum = Number(yearMatch[1]);
    if (yearNum >= 1970 && yearNum <= 2100) {
      year = yearNum;
      remainder = remainder.replace(yearMatch[0], ' ').replace(/\s+/g, ' ').trim();
    }
  }

  return { year, month, relativeDate, remainder };
}

function removePersonNameFromText(text: string, personName: string): string {
  const escaped = personName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return text.replace(new RegExp(`\\b${escaped}\\b`, 'i'), ' ').replace(/\s+/g, ' ').trim();
}

function findMentionedPersonName(message: string, people: PersonWithStats[]): string | undefined {
  const mentioned = people.filter((p) => {
    const escaped = p.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`\\b${escaped}\\b`, 'i').test(message);
  });
  if (mentioned.length !== 1) return undefined;
  return mentioned[0].name;
}

function findPersonInGenerationSubject(
  subject: string,
  people: PersonWithStats[],
): { personName: string; matchedSpan: string } | undefined {
  const fullName = findMentionedPersonName(subject, people);
  if (fullName) return { personName: fullName, matchedSpan: fullName };

  const tokens = subject.trim().split(/\s+/).filter(Boolean);
  for (let len = Math.min(tokens.length, 4); len >= 1; len--) {
    const candidate = tokens.slice(0, len).join(' ');
    const resolution = resolvePersonNames([candidate], people);
    if (resolution.ids.length !== 1 || resolution.ambiguous.length > 0) continue;
    const person = people.find((p) => p.id === resolution.ids[0]);
    if (person) return { personName: person.name, matchedSpan: candidate };
  }

  return undefined;
}

/** Parse person, date filter, and scene prompt from generation requests. */
export function parseGenerationRequestMessage(
  message: string,
  people: PersonWithStats[],
): ParsedGenerationRequest {
  const text = stripPersonIdMessageSuffix(message).trim();
  if (!text || people.length === 0) return {};

  const fromSuffix = personIdsFromMessageSuffix(message);
  if (fromSuffix?.length) {
    const person = people.find((p) => p.id === fromSuffix[0]);
    if (person) {
      const generationPrompt = removePersonNameFromText(stripGenerationPrefix(text), person.name);
      return {
        personNames: [person.name],
        generationPrompt: generationPrompt || undefined,
      };
    }
  }

  const withoutPrefix = stripGenerationPrefix(text);
  const { year, month, relativeDate, remainder } = extractGenerationDateFilter(withoutPrefix);
  const personMatch = findPersonInGenerationSubject(remainder, people);
  if (!personMatch) return { year, month, relativeDate };

  const generationPrompt =
    removePersonNameFromText(remainder, personMatch.matchedSpan) || undefined;
  return {
    personNames: [personMatch.personName],
    year,
    month,
    relativeDate,
    generationPrompt,
  };
}

/** Extract a known person name from image/video generation requests (e.g. "picture of Tammara at the beach"). */
export function extractPersonNamesFromGenerationMessage(
  message: string,
  people: PersonWithStats[],
): string[] | undefined {
  const parsed = parseGenerationRequestMessage(message, people);
  return parsed.personNames;
}

function isRefinementMessage(message: string): boolean {
  const text = stripPersonIdMessageSuffix(message).trim();
  if (text.length > 80) return false;
  if (MEDIA_KIND_PHOTO.test(text) || MEDIA_KIND_VIDEO.test(text) || MEDIA_KIND_AUDIO.test(text)) {
    return false;
  }
  return (
    shouldClearDateFilters(text) ||
    /\b(only|just|also|add|remove|narrow|widen|(?:photos?|videos?|pictures?|images?)\s+only|only\s+(?:photos?|videos?|pictures?|images?)|from last|this year|last year|most recent)\b/i.test(
      text,
    )
  );
}

export function mergeSearchFilters(
  userMessage: string,
  args: Record<string, unknown>,
  session?: AssistantSessionState,
  people?: PersonWithStats[],
): Record<string, unknown> {
  if (isClearSessionIntent(userMessage)) return { ...args };

  const baseState = fromPhotosQueryOptions(
    session?.lastSearchFilters ?? ({} as PhotosQueryOptions),
  );
  const parsed = parseLibrarySearchInput(userMessage, {
    people,
    session,
    baseState: isRefinementMessage(userMessage) ? baseState : undefined,
  });

  let merged: Record<string, unknown> = {
    ...args,
    ...librarySearchStateToToolArgs(parsed),
  };

  if (!hasPersonArgs(merged) && people && people.length > 0) {
    const fromPending = resolvePendingPersonDisambiguation(userMessage, session);
    if (fromPending?.length) merged.personIds = fromPending;
  }

  if (shouldClearDateFilters(userMessage)) {
    merged.date = undefined;
    merged.dateFrom = undefined;
    merged.dateTo = undefined;
    merged.year = undefined;
    merged.month = undefined;
    merged.relativeDate = undefined;
    merged.dateFromMs = undefined;
    merged.dateToMs = undefined;
    merged.clearDate = true;
  }

  merged = enrichFastPathSearchArgs(userMessage, merged);

  if (!hasActionableSearchArgs(merged) && hasActionableSearchState(parsed)) {
    merged = { ...merged, ...librarySearchStateToToolArgs(parsed) };
  }

  if (merged.nsfwOnly === true && Array.isArray(merged.tags)) {
    const tags = merged.tags.filter(
      (tag) => typeof tag === 'string' && tag.toLowerCase() !== 'nsfw',
    );
    if (tags.length > 0) merged.tags = tags;
    else delete merged.tags;
  }

  const mergedPersonIds = Array.isArray(merged.personIds)
    ? merged.personIds.filter((id): id is string => typeof id === 'string')
    : [];
  if (mergedPersonIds.length > 1) {
    const inferred = inferPersonMatchFromMessage(userMessage, mergedPersonIds.length);
    if (inferred) merged.personMatch = inferred;
    else if (!merged.personMatch) merged.personMatch = 'all';
  }

  return merged;
}

export function buildActiveFiltersSummary(
  options: PhotosQueryOptions,
  people: PersonWithStats[],
  locations: ManagedLocation[] = [],
): string[] {
  const labels = searchQuerySummaryLabels(fromPhotosQueryOptions(options), people, locations);
  if (
    labels.length > 0 &&
    options.dateFromMs === undefined &&
    options.dateToMs === undefined
  ) {
    return [...labels, 'all dates'];
  }
  if (labels.length > 0) return labels;
  return ['all dates'];
}

export function formatSearchReply(
  options: PhotosQueryOptions,
  total: number,
  people: PersonWithStats[],
  countOnly = false,
): string {
  const summary = buildActiveFiltersSummary(options, people).filter((s) => s !== 'all dates');
  const constraint = summary.length > 0 ? ` (${summary.join(', ')})` : '';
  const label = kindAwareMediaLabel(options.kind ?? 'all', total);

  if (countOnly) {
    if (total === 0) return `No matching media${constraint}.`;
    return `You have ${label}${constraint}.`;
  }

  if (total === 0) return `No matching media${constraint}.`;
  return `Found ${label}${constraint}.`;
}

export function computeSuggestedFollowUps(
  options: PhotosQueryOptions,
  total: number,
  context?: AssistantScreenContext,
): string[] {
  const followUps: string[] = [];
  const hasDate = options.dateFromMs !== undefined || options.dateToMs !== undefined;
  const hasPerson = (options.personIds?.length ?? 0) > 0;

  if (hasPerson && !hasDate) followUps.push('Only from last year');
  if (hasPerson && hasDate) followUps.push('All dates');
  if (total > 0 && (!options.kind || options.kind === 'all')) {
    followUps.push('Videos only');
    followUps.push('Photos only');
  }
  if (total > 50) followUps.push('Most recent 20');
  if (context?.focusPhotoId) followUps.push('Find similar');
  return followUps;
}

export function formatRequestPhotosReply(
  options: PhotosQueryOptions,
  total: number,
  requested: number,
  returned: number,
  people: PersonWithStats[],
): string {
  const summary = buildActiveFiltersSummary(options, people).filter((s) => s !== 'all dates');
  const constraint = summary.length > 0 ? ` (${summary.join(', ')})` : '';
  const label = kindAwareMediaLabel(options.kind ?? 'all', total);

  if (total === 0) return `No matching media${constraint}.`;
  if (returned < requested) {
    return `Returning ${returned} of ${label}${constraint} (${requested} requested).`;
  }
  const returnedLabel = kindAwareMediaLabel(options.kind ?? 'all', returned);
  return `Returning ${returnedLabel}${constraint}.`;
}

export function pushSearchHistory(
  session: AssistantSessionState | undefined,
  entry: AssistantSearchHistoryEntry,
  samplePhotos?: AssistantSamplePhoto[],
  toolUsed = 'queryLibrary',
): AssistantSearchState {
  const history = [...(session?.searchHistory ?? []), entry];
  return {
    ...session,
    lastToolUsed: toolUsed,
    lastSearchFilters: entry.filters,
    lastUserIntent: entry.intent,
    lastResultCount: entry.resultCount,
    lastSamplePhotos: samplePhotos?.length ? samplePhotos : session?.lastSamplePhotos,
    pendingPersonDisambiguation: undefined,
    searchHistory: history.slice(-MAX_SEARCH_HISTORY),
  };
}

type AssistantSearchState = AssistantSessionState;

export function popSearchHistory(
  session?: AssistantSessionState,
): { entry: AssistantSearchHistoryEntry; session: AssistantSessionState } | null {
  const history = session?.searchHistory ?? [];
  if (history.length < 2) return null;
  const remaining = history.slice(0, -1);
  const entry = remaining[remaining.length - 1];
  return {
    entry,
    session: {
      ...session,
      lastToolUsed: 'queryLibrary',
      lastSearchFilters: entry.filters,
      lastUserIntent: entry.intent,
      lastResultCount: entry.resultCount,
      searchHistory: remaining,
    },
  };
}

export function unresolvedPersonReply(
  names: string[],
  people: PersonWithStats[],
): string {
  const suggestions = names.flatMap((n) => fuzzySuggestPersonNames(n, people));
  const unique = [...new Set(suggestions)];
  const base = `I don't have anyone named ${names.map((n) => `"${n}"`).join(' or ')} in your library.`;
  if (unique.length > 0) {
    return `${base} Did you mean ${unique.join(', ')}?`;
  }
  return `${base} Try "list people" to see who is in your library.`;
}

export function buildPersonDisambiguationResponse(
  query: string,
  optionIds: string[],
  people: PersonWithStats[],
  session?: AssistantSessionState,
  toolUsed: AgentToolId = 'queryLibrary',
): AssistantChatResponse {
  const options = optionIds
    .map((id) => people.find((p) => p.id === id))
    .filter((p): p is PersonWithStats => Boolean(p));
  return {
    reply: `Which "${query}" did you mean?`,
    toolUsed,
    disambiguation: {
      kind: 'person',
      query,
      options: options.map((p) => ({
        id: p.id,
        name: p.name,
        photoCount: p.photoCount,
      })),
    },
    sessionState: {
      ...session,
      pendingPersonDisambiguation: {
        query,
        options: options.map((p) => ({ id: p.id, name: p.name })),
      },
    },
  };
}

export function formatPersonFilteredZeroReply(
  options: PhotosQueryOptions,
  people: PersonWithStats[],
  locations: ManagedLocation[] = [],
): string | undefined {
  const personIds = options.personIds ?? [];
  if (personIds.length === 0) return undefined;

  const named = personIds
    .map((id) => people.find((p) => p.id === id))
    .filter((p): p is PersonWithStats => Boolean(p));
  if (named.length === 0) return undefined;
  if (!named.some((p) => p.photoCount > 0)) return undefined;

  const summary = buildActiveFiltersSummary(options, people, locations).filter(
    (s) => s !== 'all dates',
  );
  const constraint = summary.length > 0 ? ` (${summary.join(', ')})` : '';
  const names = named.map((p) => p.name).join(' & ');
  const verb = named.length === 1 ? 'has' : 'have';
  const countText =
    named.length === 1
      ? `${named[0]!.photoCount} tagged photo${named[0]!.photoCount === 1 ? '' : 's'} library-wide`
      : named.map((p) => `${p.name}: ${p.photoCount}`).join('; ') + ' library-wide';

  return `No matching media${constraint}. ${names} ${verb} ${countText}. Try All photos, all dates, or a broader media type.`;
}
