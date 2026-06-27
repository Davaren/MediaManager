import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';

export interface EditorModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus: OrchestrationBus;
}

export function registerEditorOrchestration(_deps: EditorModuleDeps): () => void {
  return () => {};
}
