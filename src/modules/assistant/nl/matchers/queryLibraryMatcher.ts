import { isDuplicateScanIntent } from '../lexicon';
import {
  hasActionableSearchTurn,
  parseAssistantSearchTurn,
} from '@shared/librarySearch/parseAssistantSearchTurn';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const queryLibraryMatcher: AssistantNlMatcher = {
  id: 'queryLibrary',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    if (isDuplicateScanIntent(text)) return null;

    const turn = parseAssistantSearchTurn(text, {
      people: input.people,
      session: input.session,
    });
    if (!hasActionableSearchTurn(turn)) return null;

    return {
      confidence: 'high',
      reason: 'queryLibrary:search-turn',
      result: {
        kind: 'direct',
        toolCall: { tool: 'queryLibrary', args: turn.toolArgs },
        reason: 'queryLibrary:search-turn',
      },
    };
  },
};
