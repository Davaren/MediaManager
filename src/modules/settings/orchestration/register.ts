import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';
import type { OrchestrationHandlers } from '../../../orchestration/context';

export interface SettingsModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus?: OrchestrationBus;
  registerHandlers: (patch: Partial<OrchestrationHandlers>) => () => void;
}

export function registerSettingsOrchestration(deps: SettingsModuleDeps): () => void {
  const invalidateSettings = () => {
    void deps.queryClient.invalidateQueries({ queryKey: ['settings'] });
  };
  return deps.registerHandlers({ invalidateSettings });
}
