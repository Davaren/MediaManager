import type { AssistantSessionState, PersonWithStats } from '../types';
import { fromPhotosQueryOptions } from './fromPhotosQueryOptions';
import { isSearchRefinement } from './isSearchRefinement';
import {
  hasActionableSearchState,
  librarySearchStateToToolArgs,
  parseLibrarySearchInput,
} from './parseLibrarySearchInput';
import type { LibrarySearchState } from './librarySearchState';
import { sampleCountFromMessage } from './parseResultLimit';

export interface ParsedAssistantSearchTurn {
  state: LibrarySearchState;
  toolArgs: Record<string, unknown>;
  mode: 'browse' | 'count' | 'sample';
  disambiguation?: { query: string; optionIds: string[] };
}

export interface ParseAssistantSearchTurnOptions {
  people?: PersonWithStats[];
  session?: AssistantSessionState;
  primaryPersonId?: string;
}

export function parseAssistantSearchTurn(
  message: string,
  options: ParseAssistantSearchTurnOptions = {},
): ParsedAssistantSearchTurn {
  const { people = [], session, primaryPersonId } = options;
  const baseState = session?.lastSearchFilters
    ? fromPhotosQueryOptions(session.lastSearchFilters)
    : undefined;

  const state = parseLibrarySearchInput(message, {
    people,
    session,
    baseState: isSearchRefinement(message, session) ? baseState : undefined,
    primaryPersonId,
  });

  const toolArgs = librarySearchStateToToolArgs(state);
  const countOnly = /\bhow many\b/i.test(message);
  const sampleCount = sampleCountFromMessage(message);

  let mode: 'browse' | 'count' | 'sample' = 'browse';
  if (sampleCount !== undefined) mode = 'sample';
  else if (countOnly) mode = 'count';

  if (mode === 'sample' && sampleCount !== undefined) {
    toolArgs.mode = 'sample';
    toolArgs.count = sampleCount;
  } else if (mode === 'count') {
    toolArgs.mode = 'count';
  } else {
    toolArgs.mode = 'browse';
  }

  return {
    state,
    toolArgs,
    mode,
    disambiguation: state.personDisambiguation
      ? {
          query: state.personDisambiguation.query,
          optionIds: state.personDisambiguation.optionIds,
        }
      : undefined,
  };
}

export function hasActionableSearchTurn(turn: ParsedAssistantSearchTurn): boolean {
  return hasActionableSearchState(turn.state);
}
