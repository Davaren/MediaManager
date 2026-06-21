import { useCallback } from 'react';
import { useOrchestrationPublish } from './OrchestrationProvider';

export function useCatalogRequestSync() {
  const { publish } = useOrchestrationPublish();
  return useCallback(
    (reason: string, wizardId?: string) => {
      publish('catalog.requestSync', { reason, wizardId }, 'client.requestSync');
    },
    [publish],
  );
}
