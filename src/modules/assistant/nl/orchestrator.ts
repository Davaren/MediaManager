import { sessionMatcher } from './matchers/sessionMatcher';
import { unsupportedUiToolMatcher } from './matchers/unsupportedUiToolMatcher';
import { libraryActionMatcher } from './matchers/libraryActionMatcher';
import { generateMatcher } from './matchers/generateMatcher';
import { describeMatcher } from './matchers/describeMatcher';
import { listMatcher } from './matchers/listMatcher';
import { queryLibraryMatcher } from './matchers/queryLibraryMatcher';
import { suggestToolForLlm } from './lexicon';
import { isCompoundToolIntent, isConversationalQuestion } from './confidence';
import type { AssistantNlInput, AssistantNlMatcher, AssistantRouteResult } from './types';

const MATCHERS: AssistantNlMatcher[] = [
  sessionMatcher,
  unsupportedUiToolMatcher,
  libraryActionMatcher,
  generateMatcher,
  describeMatcher,
  listMatcher,
  queryLibraryMatcher,
];

export function routeAssistantNl(input: AssistantNlInput): AssistantRouteResult {
  const text = input.message.trim();
  if (!text) {
    return { kind: 'llm', suggestedTool: 'queryLibrary', reason: 'empty' };
  }

  if (isConversationalQuestion(text) || isCompoundToolIntent(text)) {
    return {
      kind: 'llm',
      suggestedTool: suggestToolForLlm(text, input.people),
      reason: 'conversational-or-compound',
    };
  }

  for (const matcher of MATCHERS) {
    const proposal = matcher.match(input);
    if (proposal?.confidence === 'high') {
      return proposal.result;
    }
  }

  return {
    kind: 'llm',
    suggestedTool: suggestToolForLlm(text, input.people),
    reason: 'no-high-confidence-match',
  };
}

/** @deprecated Use routeAssistantNl */
export const routeAssistantIntent = routeAssistantNl;

export { MATCHERS };
