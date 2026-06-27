import type { AssistantNlInput } from './types';

export function resolveScopeLocationIds(input: AssistantNlInput): string[] {
  if (input.scopeLocationIds?.length) return input.scopeLocationIds;
  if (input.context?.locationId) return [input.context.locationId];
  return [];
}
