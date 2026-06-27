import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';

export interface AssistantModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus: OrchestrationBus;
}

export function registerAssistantOrchestration(_deps: AssistantModuleDeps): () => void {
  return () => {};
}
