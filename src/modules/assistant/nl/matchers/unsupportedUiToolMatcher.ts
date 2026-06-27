import { matchUnsupportedUiTool, unsupportedUiToolLabel } from '../lexicon';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const unsupportedUiToolMatcher: AssistantNlMatcher = {
  id: 'unsupportedUiTool',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    const tool = matchUnsupportedUiTool(text);
    if (!tool) return null;

    return {
      confidence: 'high',
      reason: `unsupportedUiTool:${tool}`,
      result: {
        kind: 'session',
        response: {
          reply: `Open **${unsupportedUiToolLabel(tool)}** from the Tools menu to do that.`,
          toolUsed: 'libraryAction',
        },
        reason: `unsupportedUiTool:${tool}`,
      },
    };
  },
};
