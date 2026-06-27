import type {
  AssistantChatResponse,
  AssistantScreenContext,
  AssistantSessionState,
  PersonWithStats,
  PhotosQueryOptions,
} from '@shared/types';
import {
  buildActiveFiltersSummary,
  computeSuggestedFollowUps,
  formatSearchReply,
  popSearchHistory,
} from '@shared/assistantSearch';
import type { AssistantRouteResult } from './types';

export function applyAssistantSessionRoute(
  routed: AssistantRouteResult,
  queryPhotosCount: (options: PhotosQueryOptions) => number,
  people: PersonWithStats[],
  session: AssistantSessionState | undefined,
  context?: AssistantScreenContext,
): AssistantChatResponse | null {
  if (routed.kind === 'undo') {
    const popped = popSearchHistory(session);
    if (popped) {
      const options = popped.entry.filters as PhotosQueryOptions;
      const total = queryPhotosCount(options);
      return {
        reply: `Restored previous search. ${formatSearchReply(options, total, people)}`,
        suggestedFilters: options,
        resultCount: total,
        toolUsed: 'queryLibrary',
        sessionState: popped.session,
        activeFiltersSummary: buildActiveFiltersSummary(options, people),
        suggestedFollowUps: computeSuggestedFollowUps(options, total, context),
      };
    }
    return {
      reply: 'Nothing to undo — no prior search in this session.',
      sessionState: session,
      toolUsed: 'queryLibrary',
    };
  }

  if (routed.kind === 'clear') {
    return {
      reply: 'Search session cleared.',
      sessionState: undefined,
      toolUsed: 'queryLibrary',
    };
  }

  return null;
}
