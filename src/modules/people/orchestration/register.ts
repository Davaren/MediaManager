import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';

export interface PeopleModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus: OrchestrationBus;
}

/** People handler registration (bus subscribers via `registerPeopleBusSubscribers`). */
export function registerPeopleOrchestration(_deps: PeopleModuleDeps): () => void {
  return () => {};
}
