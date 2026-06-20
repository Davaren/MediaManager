import type {
  AiSettings,
  AssistantChatRequest,
  AssistantChatResponse,
  AssistantConfirmRequest,
  AssistantConfirmResponse,
  PhotosQueryOptions,
} from '../../shared/types';
import { DEFAULT_AI_SETTINGS } from '../../shared/types';
import { mergeAiCapabilities, isLibraryAssistantSearchEnabled } from '../../shared/aiCapabilities';
import { isEmbeddedChatProvider } from '../../shared/aiProviders';
import {
  buildActiveFiltersSummary,
  computeSuggestedFollowUps,
  formatSearchReply,
  isClearSessionIntent,
  isUndoIntent,
  popSearchHistory,
} from '../../shared/assistantSearch';
import { scopeLocationIdsFromContext } from '../../shared/assistantContext';
import { routeAssistantIntent } from '../../shared/assistantIntentRouter';
import { runSingleShotAssistant, type AssistantTurnContext } from '../../shared/assistantRunner';
import type { RoutedToolCall } from '../../shared/assistantIntentRouter';
import type { AgentToolId } from '../../shared/agentTools';
import { validateToolArgs } from '../../shared/agentToolsRegistry';
import { buildSearchOptionsFromToolArgs } from '../../shared/buildSearchOptions';
import { completeEmbeddedViaWorker } from '../../ai/embedded/gemmaClient';
import type { LibraryAssistantDeps } from '../../assistant/deps';
import { loadMobileStore, allSummaries, getMobileStoreSync } from './store';
import { queryMobilePhotos } from './photosQuery';
import { hammingDistanceHex } from '../../shared/dhashCodec';
import { pushSearchHistory } from '../../shared/assistantSearch';

function mobileUnavailable(tool: string): AssistantChatResponse {
  return {
    reply: `${tool} is not available on mobile yet. Try searching your gallery instead.`,
    toolUsed: tool,
  };
}

async function executeMobileTool(
  toolCall: RoutedToolCall,
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  userQuery: string,
  turn: AssistantTurnContext,
  session?: import('../../shared/types').AssistantSessionState,
): Promise<AssistantChatResponse> {
  const toolId = toolCall.tool;
  const validated = validateToolArgs(toolId, toolCall.args);
  if (!validated.ok) {
    return { reply: validated.error, toolUsed: toolId, sessionState: session };
  }

  const people = turn.people;
  const locations = turn.locations;
  const scopeLocationIds = turn.scopeLocationIds;

  switch (toolId) {
    case 'listLibrary': {
      if (toolCall.args.what === 'locations') {
        const labels = locations.map((l) => l.label || l.path);
        return {
          reply: labels.length > 0 ? `Locations: ${labels.join(', ')}.` : 'No gallery indexed.',
          toolUsed: 'listLibrary',
        };
      }
      return {
        reply:
          people.length > 0
            ? `Known people: ${people.map((p) => p.name).join(', ')}.`
            : 'People tagging is not available on mobile.',
        toolUsed: 'listLibrary',
      };
    }
    case 'queryLibrary': {
      const mode = toolCall.args.mode ?? 'browse';
      const built = buildSearchOptionsFromToolArgs(
        toolCall.args,
        people,
        scopeLocationIds,
        locations,
      );
      if ('error' in built) {
        return { reply: built.error, toolUsed: toolId, sessionState: session };
      }
      const options = built;
      const total = deps.queryPhotosCount(options);
      const countOnly = mode === 'count';
      const reply = formatSearchReply(options, total, people, countOnly);
      const sampleLimit =
        mode === 'sample' ? Math.min(10, Number(toolCall.args.count) || 6) : 6;
      let samplePhotos: { id: string; name: string }[] | undefined;
      if (total > 0 && !countOnly) {
        const sampleResult = deps.queryPhotos({ ...options, limit: sampleLimit });
        samplePhotos = sampleResult.sections
          .flatMap((s) => s.photos)
          .slice(0, sampleLimit)
          .map((p) => ({ id: p.id, name: p.name }));
      }
      const sessionState = pushSearchHistory(
        session,
        { filters: options, intent: userQuery, resultCount: total },
        samplePhotos,
      );
      return {
        reply,
        suggestedFilters: countOnly ? undefined : options,
        resultCount: total,
        toolUsed: 'queryLibrary',
        sessionState,
        activeFiltersSummary: buildActiveFiltersSummary(options, people),
        suggestedFollowUps: computeSuggestedFollowUps(options, total, turn.screenContext),
      };
    }
    case 'describeMedia': {
      const photoId = typeof toolCall.args.photoId === 'string' ? toolCall.args.photoId.trim() : '';
      if (!photoId) {
        return { reply: 'Specify a photo to find similar images.', toolUsed: 'describeMedia' };
      }
      const result = await deps.findSimilar(photoId, { locationIds: scopeLocationIds });
      const count = result.matches.length;
      return {
        reply:
          count === 0
            ? 'No similar photos found.'
            : `Found ${count} similar photo${count === 1 ? '' : 's'}.`,
        resultCount: count + 1,
        toolUsed: 'describeMedia',
      };
    }
    default:
      return mobileUnavailable(toolId);
  }
}

export function createMobileAssistantDeps(): LibraryAssistantDeps {
  const galleryLocation = (): import('../../shared/types').ManagedLocation => ({
    id: 'device-gallery',
    path: 'Device Gallery',
    addedAt: Date.now(),
    kind: 'folder',
    label: 'Device Gallery',
  });

  return {
    queryPhotosCount(options) {
      const store = getMobileStoreSync();
      const all = allSummaries(store);
      return queryMobilePhotos(all, options).total;
    },
    queryPhotos(options) {
      const store = getMobileStoreSync();
      const all = allSummaries(store);
      return queryMobilePhotos(all, options);
    },
    listPeople: () => [],
    getLocations: () => [galleryLocation()],
    async findSimilar(photoId, options) {
      const store = await loadMobileStore();
      const record = store.index.photos[photoId];
      if (!record?.dhash) {
        return { anchorId: photoId, matches: [] };
      }
      const threshold = options?.threshold ?? 8;
      const matches: { id: string; distance: number }[] = [];
      for (const other of Object.values(store.index.photos)) {
        if (other.id === photoId || !other.dhash) continue;
        const dist = hammingDistanceHex(record.dhash, other.dhash);
        if (dist <= threshold) matches.push({ id: other.id, distance: dist });
      }
      return { anchorId: photoId, matches };
    },
    getPhotoAnalysis: () => null,
    getPhotoMetadata: () => null,
    planOrganize: () => ({ moves: [], alreadyOrganized: 0, pattern: 'year-month', copyOnly: true }),
    applyOrganize: async () => undefined,
    scanDupes: async () => undefined,
    startAnalysis: async () => undefined,
  };
}

export async function runMobileAssistantChat(
  request: AssistantChatRequest,
): Promise<AssistantChatResponse> {
  const store = await loadMobileStore();
  const ai: AiSettings = { ...DEFAULT_AI_SETTINGS, ...store.settings.ai };
  const caps = mergeAiCapabilities(ai.aiCapabilities);
  if (!isLibraryAssistantSearchEnabled(ai) && !caps.libraryAssistantChat) {
    throw new Error('Library Assistant is disabled. Enable it in Settings → AI.');
  }

  const lastUser = [...request.messages].reverse().find((m) => m.role === 'user');
  if (!lastUser?.content.trim()) {
    throw new Error('Message is required');
  }

  const deps = createMobileAssistantDeps();
  const people = deps.listPeople();
  const locations = deps.getLocations();
  const userMessage = lastUser.content.trim();
  let session = request.sessionState;
  const scopeLocationIds = scopeLocationIdsFromContext(request.context);

  const turn: AssistantTurnContext = {
    people,
    locations,
    scopeLocationIds,
    screenContext: request.context,
  };

  if (isUndoIntent(userMessage)) {
    const popped = popSearchHistory(session);
    if (popped) {
      session = popped.session;
      const options = popped.entry.filters as PhotosQueryOptions;
      const total = deps.queryPhotosCount(options);
      return {
        reply: `Restored previous search. ${formatSearchReply(options, total, people)}`,
        suggestedFilters: options,
        resultCount: total,
        toolUsed: 'queryLibrary',
        sessionState: session,
        activeFiltersSummary: buildActiveFiltersSummary(options, people),
        suggestedFollowUps: computeSuggestedFollowUps(options, total, request.context),
      };
    }
  }

  if (isClearSessionIntent(userMessage)) {
    session = undefined;
  }

  const routed = routeAssistantIntent({
    message: userMessage,
    people,
    locations,
    context: request.context,
    session,
  });

  if (routed.kind === 'direct') {
    return executeMobileTool(routed.toolCall, ai, deps, userMessage, turn, session);
  }

  if (!caps.libraryAssistantChat || !isEmbeddedChatProvider(ai)) {
    return {
      reply:
        'I can search your library locally, but that question needs a chat model. Try rephrasing as a filter.',
      sessionState: session,
    };
  }

  return runSingleShotAssistant({
    ai,
    request,
    userMessage,
    session,
    turn,
    suggestedTool: routed.suggestedTool,
    deps: {
      completeChat: async (messages, tools) => completeEmbeddedViaWorker(messages, tools),
      executeTool: (toolCall, _ai, t, query, sess) =>
        executeMobileTool(toolCall, ai, deps, query, t, sess),
    },
  });
}

export async function confirmMobileAssistantAction(
  _request: AssistantConfirmRequest,
): Promise<AssistantConfirmResponse> {
  return { ok: true, reply: 'This action is not available on mobile.' };
}
