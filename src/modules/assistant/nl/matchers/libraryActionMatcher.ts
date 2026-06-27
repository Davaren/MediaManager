import { resolveScopeLocationIds } from '../scopeLocation';
import {
  isAnalysisJobIntent,
  isAnalysisSelectionIntent,
  isDuplicateScanIntent,
  isOrganizePlanIntent,
  parseAnalysisJobArgs,
  parseOrganizePattern,
} from '../lexicon';
import type { AssistantNlInput, AssistantNlMatcher, RouteProposal } from '../types';

export const libraryActionMatcher: AssistantNlMatcher = {
  id: 'libraryAction',
  match(input: AssistantNlInput): RouteProposal | null {
    const text = input.message.trim();
    if (!text) return null;

    if (isDuplicateScanIntent(text)) {
      const locationIds = resolveScopeLocationIds(input);
      if (!locationIds.length) {
        return {
          confidence: 'high',
          reason: 'libraryAction:duplicates-no-scope',
          result: {
            kind: 'session',
            response: {
              reply:
                'Choose a folder or location in the sidebar first, then ask me to scan for duplicates there.',
              toolUsed: 'libraryAction',
            },
            reason: 'libraryAction:duplicates-no-scope',
          },
        };
      }
      return {
        confidence: 'high',
        reason: 'libraryAction:scan-duplicates',
        result: {
          kind: 'direct',
          toolCall: {
            tool: 'libraryAction',
            args: { action: 'scanDuplicates', locationIds },
          },
          reason: 'libraryAction:scan-duplicates',
        },
      };
    }

    if (isOrganizePlanIntent(text)) {
      const pattern = parseOrganizePattern(text);
      const locationIds = resolveScopeLocationIds(input);
      return {
        confidence: 'high',
        reason: 'libraryAction:organize',
        result: {
          kind: 'direct',
          toolCall: {
            tool: 'libraryAction',
            args: {
              action: 'organize',
              pattern: pattern.pattern,
              cleanupEmptyDirs: pattern.cleanupEmptyDirs,
              locationIds: locationIds.length ? locationIds : undefined,
            },
          },
          reason: 'libraryAction:organize',
        },
      };
    }

    if (isAnalysisJobIntent(text) || isAnalysisSelectionIntent(text)) {
      const steps = parseAnalysisJobArgs(text);
      return {
        confidence: 'high',
        reason: 'libraryAction:analyze',
        result: {
          kind: 'direct',
          toolCall: {
            tool: 'libraryAction',
            args: {
              action: 'analyze',
              selectionOnly: isAnalysisSelectionIntent(text),
              ...steps,
            },
          },
          reason: 'libraryAction:analyze',
        },
      };
    }

    return null;
  },
};
