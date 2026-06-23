import type { AgentToolId } from './agentTools';
import type {
  AssistantChatResponse,
  AssistantScreenContext,
  AssistantSessionState,
  ManagedLocation,
  PersonWithStats,
} from './types';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
  tooManySelectedReply,
} from './generationReference';
import {
  isClearSessionIntent,
  isSearchIntent,
  isUndoIntent,
  parseGenerationRequestMessage,
  buildPersonDisambiguationResponse,
} from './assistantSearch';
import {
  extractVideoMotionPrompt,
  isDescribeFocusIntent,
  isImageGenerationIntent,
  isListLocationsIntent,
  isListPeopleIntent,
  isSimilarFocusIntent,
  isVideoGenerationIntent,
  shouldChainImageToVideo,
  shouldUseLastGeneratedImage,
} from './assistantGenerationIntents';

export interface RoutedToolCall {
  tool: AgentToolId;
  args: Record<string, unknown>;
}

export type AssistantRouteResult =
  | { kind: 'direct'; toolCall: RoutedToolCall }
  | { kind: 'session'; response: AssistantChatResponse }
  | { kind: 'llm'; suggestedTool: AgentToolId };

export interface RouteAssistantIntentInput {
  message: string;
  people: PersonWithStats[];
  locations: ManagedLocation[];
  context?: AssistantScreenContext;
  session?: AssistantSessionState;
}

import { sampleCountFromMessage } from './librarySearch/parseResultLimit';
import {
  hasActionableSearchState,
  librarySearchStateToToolArgs,
  parseLibrarySearchInput,
} from './librarySearch/parseLibrarySearchInput';
import { fromPhotosQueryOptions } from './librarySearch/fromPhotosQueryOptions';

function buildQueryLibraryRoute(
  message: string,
  session: AssistantSessionState | undefined,
  people: PersonWithStats[],
): AssistantRouteResult | null {
  if (session?.pendingPersonDisambiguation) return null;

  const baseState = session?.lastSearchFilters
    ? fromPhotosQueryOptions(session.lastSearchFilters)
    : undefined;

  const parsed = parseLibrarySearchInput(message, { people, session, baseState });
  if (parsed.personDisambiguation) {
    return {
      kind: 'session',
      response: buildPersonDisambiguationResponse(
        parsed.personDisambiguation.query,
        parsed.personDisambiguation.optionIds,
        people,
        session,
      ),
    };
  }
  if (!hasActionableSearchState(parsed)) {
    if (!isSearchIntent(message, people)) return null;
    return null;
  }

  const countOnly = /\bhow many\b/i.test(message);
  const sampleCount = sampleCountFromMessage(message);
  const args = librarySearchStateToToolArgs(parsed);

  if (sampleCount !== undefined) {
    return {
      kind: 'direct',
      toolCall: { tool: 'queryLibrary', args: { mode: 'sample', count: sampleCount, ...args } },
    };
  }
  if (countOnly) {
    return {
      kind: 'direct',
      toolCall: { tool: 'queryLibrary', args: { mode: 'count', ...args } },
    };
  }
  return {
    kind: 'direct',
    toolCall: { tool: 'queryLibrary', args: { mode: 'browse', ...args } },
  };
}

function buildGenerateMediaArgs(
  message: string,
  people: PersonWithStats[],
  context?: AssistantScreenContext,
  session?: AssistantSessionState,
): RoutedToolCall | null {
  const videoIntent = isVideoGenerationIntent(message);
  const imageIntent = isImageGenerationIntent(message);
  if (!videoIntent && !imageIntent) return null;

  if (shouldChainImageToVideo(message)) {
    const parsed = parseGenerationRequestMessage(message, people);
    return {
      tool: 'generateMedia',
      args: {
        kind: 'image',
        prompt: parsed.generationPrompt ?? message,
        personNames: parsed.personNames,
        year: parsed.year,
        month: parsed.month,
        relativeDate: parsed.relativeDate,
      },
    };
  }

  if (videoIntent && shouldUseLastGeneratedImage(session, message, context)) {
    const motionPrompt =
      extractVideoMotionPrompt(message) ?? 'natural motion bringing the scene to life';
    return {
      tool: 'generateMedia',
      args: { kind: 'video', prompt: motionPrompt, referenceGeneratedImage: true },
    };
  }

  const parsed = parseGenerationRequestMessage(message, people);
  const kind = videoIntent && !imageIntent ? 'video' : 'image';
  const args: Record<string, unknown> = {
    kind,
    prompt: parsed.generationPrompt ?? message,
    personNames: parsed.personNames,
    year: parsed.year,
    month: parsed.month,
    relativeDate: parsed.relativeDate,
  };

  if (context?.personId && !parsed.personNames?.length) {
    args.personId = context.personId;
  }

  if (context?.selectedPhotoIds?.length) {
    args.referencePhotoIds = context.selectedPhotoIds.slice(0, MAX_SELECTED_REFERENCE_PHOTOS);
  } else if (context?.focusPhotoId) {
    args.referencePhotoIds = [context.focusPhotoId];
  }

  return { tool: 'generateMedia', args };
}

function tooManySelectionResponse(count: number, max = MAX_SELECTED_REFERENCE_PHOTOS): AssistantRouteResult {
  return {
    kind: 'session',
    response: { reply: tooManySelectedReply(count, max), toolUsed: 'generateMedia' },
  };
}

export function suggestToolForLlm(message: string): AgentToolId {
  if (isMediaGenerationRoute(message)) return 'generateMedia';
  if (isListPeopleIntent(message) || isListLocationsIntent(message)) return 'listLibrary';
  if (isSearchIntent(message, [])) return 'queryLibrary';
  if (/\b(organize|duplicate|analy[sz]e)\b/i.test(message)) return 'libraryAction';
  if (/\b(describe|similar)\b/i.test(message)) return 'describeMedia';
  return 'queryLibrary';
}

function isMediaGenerationRoute(message: string): boolean {
  return isImageGenerationIntent(message) || isVideoGenerationIntent(message);
}

export function routeAssistantIntent(input: RouteAssistantIntentInput): AssistantRouteResult {
  const { message, people, locations, context, session } = input;
  const text = message.trim();
  if (!text) return { kind: 'llm', suggestedTool: 'queryLibrary' };

  if (isUndoIntent(text) || isClearSessionIntent(text)) {
    return { kind: 'llm', suggestedTool: 'queryLibrary' };
  }

  if (
    isImageGenerationIntent(text) &&
    context?.personId &&
    context.selectedPhotoIds &&
    context.selectedPhotoIds.length > MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR
  ) {
    return tooManySelectionResponse(
      context.selectedPhotoIds.length,
      MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
    );
  }

  if (
    isImageGenerationIntent(text) &&
    context?.selectedPhotoIds &&
    context.selectedPhotoIds.length > MAX_SELECTED_REFERENCE_PHOTOS
  ) {
    return tooManySelectionResponse(context.selectedPhotoIds.length);
  }

  const gen = buildGenerateMediaArgs(text, people, context, session);
  if (gen) return { kind: 'direct', toolCall: gen };

  if (isSimilarFocusIntent(text, context)) {
    return {
      kind: 'direct',
      toolCall: {
        tool: 'describeMedia',
        args: { photoId: context!.focusPhotoId!, mode: 'similar' },
      },
    };
  }

  if (isDescribeFocusIntent(text, context)) {
    return {
      kind: 'direct',
      toolCall: {
        tool: 'describeMedia',
        args: { photoId: context!.focusPhotoId!, mode: 'describe' },
      },
    };
  }

  if (isListPeopleIntent(text) && !isSearchIntent(text, people)) {
    return { kind: 'direct', toolCall: { tool: 'listLibrary', args: { what: 'people' } } };
  }

  if (isListLocationsIntent(text)) {
    return { kind: 'direct', toolCall: { tool: 'listLibrary', args: { what: 'locations' } } };
  }

  const queryRoute = buildQueryLibraryRoute(text, session, people);
  if (queryRoute) return queryRoute;

  return { kind: 'llm', suggestedTool: suggestToolForLlm(text) };
}
