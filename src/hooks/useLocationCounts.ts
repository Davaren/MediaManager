import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { api } from '../api';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import type { LocationCounts } from '../shared/types';

import { useStartupBypassEnabled } from '../hooks/useBypassToggles';

export const locationCountsKey = ['locations', 'counts'] as const;

export function useLocationCounts(): LocationCounts | undefined {
  const queryClient = useQueryClient();
  const { registerHandlers } = useOrchestrationPublish();
  const locationCountsLoadEnabled = useStartupBypassEnabled('locationCounts');
  const { data } = useQuery({
    queryKey: locationCountsKey,
    queryFn: () => api.getLocationCounts(),
    enabled: locationCountsLoadEnabled,
    staleTime: 30_000,
  });

  const invalidateCounts = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: locationCountsKey });
  }, [queryClient]);

  useEffect(() => {
    return registerHandlers({ invalidateLocationCounts: invalidateCounts });
  }, [registerHandlers, invalidateCounts]);

  return data;
}
