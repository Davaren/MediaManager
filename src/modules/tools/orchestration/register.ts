import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';

export interface ToolsModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus: OrchestrationBus;
}

export function registerToolsOrchestration(_deps: ToolsModuleDeps): () => void {
  return () => {};
}
