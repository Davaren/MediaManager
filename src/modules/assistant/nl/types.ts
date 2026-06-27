import type { AgentToolId } from '@shared/agentTools';
import type {
  AssistantChatResponse,
  AssistantScreenContext,
  AssistantSessionState,
  ManagedLocation,
  PersonWithStats,
} from '@shared/types';

export interface RoutedToolCall {
  tool: AgentToolId;
  args: Record<string, unknown>;
}

export type AssistantRouteResult =
  | { kind: 'direct'; toolCall: RoutedToolCall; reason?: string }
  | { kind: 'session'; response: AssistantChatResponse; reason?: string }
  | { kind: 'undo'; reason?: string }
  | { kind: 'clear'; reason?: string }
  | { kind: 'llm'; suggestedTool: AgentToolId; reason?: string };

export interface AssistantNlInput {
  message: string;
  people: PersonWithStats[];
  locations: ManagedLocation[];
  context?: AssistantScreenContext;
  session?: AssistantSessionState;
  scopeLocationIds?: string[];
}

/** @deprecated Use AssistantNlInput */
export type RouteAssistantIntentInput = AssistantNlInput;

export type RouteConfidence = 'high' | 'low';

export interface RouteProposal {
  confidence: RouteConfidence;
  result: AssistantRouteResult;
  reason: string;
}

export interface AssistantNlMatcher {
  readonly id: string;
  match(input: AssistantNlInput): RouteProposal | null;
}
