import type { QueryClient } from '@tanstack/react-query';
import type { MediaManagerApi } from '@shared/api.types';
import type { OrchestrationBus } from '../../../orchestration/bus';

export interface PhoneModuleDeps {
  api: MediaManagerApi;
  queryClient: QueryClient;
  bus: OrchestrationBus;
}

export function registerPhoneOrchestration(_deps: PhoneModuleDeps): () => void {
  return () => {};
}
