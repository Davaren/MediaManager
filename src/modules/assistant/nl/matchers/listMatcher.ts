import { isListLocationsIntent, isListPeopleIntent } from '../lexicon';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const listMatcher: AssistantNlMatcher = {
  id: 'list',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    if (isListPeopleIntent(text)) {
      return {
        confidence: 'high',
        reason: 'list:people',
        result: {
          kind: 'direct',
          toolCall: { tool: 'listLibrary', args: { kind: 'people' } },
          reason: 'list:people',
        },
      };
    }

    if (isListLocationsIntent(text)) {
      return {
        confidence: 'high',
        reason: 'list:locations',
        result: {
          kind: 'direct',
          toolCall: { tool: 'listLibrary', args: { kind: 'locations' } },
          reason: 'list:locations',
        },
      };
    }

    return null;
  },
};
