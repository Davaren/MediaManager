import {
  buildPersonDisambiguationResponse,
  resolvePendingPersonDisambiguation,
} from '@shared/assistantSearch';
import { isClearSessionIntent, isUndoIntent } from '../lexicon';
import {
  hasActionableSearchTurn,
  parseAssistantSearchTurn,
} from '@shared/librarySearch/parseAssistantSearchTurn';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const sessionMatcher: AssistantNlMatcher = {
  id: 'session',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    if (isUndoIntent(text)) {
      return {
        confidence: 'high',
        reason: 'session:undo',
        result: { kind: 'undo', reason: 'session:undo' },
      };
    }

    if (isClearSessionIntent(text)) {
      return {
        confidence: 'high',
        reason: 'session:clear',
        result: { kind: 'clear', reason: 'session:clear' },
      };
    }

    const resolvedIds = resolvePendingPersonDisambiguation(text, input.session);
    if (resolvedIds?.length) {
      const turn = parseAssistantSearchTurn(text, {
        people: input.people,
        session: input.session,
        primaryPersonId: resolvedIds[0],
      });
      if (hasActionableSearchTurn(turn)) {
        return {
          confidence: 'high',
          reason: 'session:disambiguation-resolved',
          result: {
            kind: 'direct',
            toolCall: { tool: 'queryLibrary', args: turn.toolArgs },
            reason: 'session:disambiguation-resolved',
          },
        };
      }
    }

    const turn = parseAssistantSearchTurn(text, {
      people: input.people,
      session: input.session,
    });
    if (turn.disambiguation) {
      return {
        confidence: 'high',
        reason: 'session:person-disambiguation',
        result: {
          kind: 'session',
          response: buildPersonDisambiguationResponse(
            turn.disambiguation.query,
            turn.disambiguation.optionIds,
            input.people,
            input.session,
          ),
          reason: 'session:person-disambiguation',
        },
      };
    }

    return null;
  },
};
