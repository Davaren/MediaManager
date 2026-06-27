import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';
import type { OrchestrationHandlers } from '../../../orchestration/context';

export interface LibraryModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus?: OrchestrationBus;
  registerHandlers: (patch: Partial<OrchestrationHandlers>) => () => void;
}

/** Wires library handler callbacks into the orchestration context. */
export function registerLibraryOrchestration(
  deps: LibraryModuleDeps,
  handlers: Partial<OrchestrationHandlers>,
): () => void {
  return deps.registerHandlers(handlers);
}
