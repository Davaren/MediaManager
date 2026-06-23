import { useCallback } from 'react';
import { useOrchestrationPublish } from './OrchestrationProvider';
import type { CatalogSyncScope } from './topics';

export function useCatalogRequestSync() {
  const { publish } = useOrchestrationPublish();
  return useCallback(
    (reason: string, wizardId?: string, scope?: CatalogSyncScope) => {
      publish('catalog.requestSync', { reason, wizardId, scope }, 'client.requestSync');
    },
    [publish],
  );
}
