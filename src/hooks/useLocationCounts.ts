import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import type { LocationCounts } from '../shared/types';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadBypassed, noteAppLoadMilestone } from '@shell/appLoadLog';

import { useStartupBypassEnabled } from '../hooks/useBypassToggles';
import { useCatalogReady } from '../hooks/useCatalogReady';

export const locationCountsKey = ['locations', 'counts'] as const;

export function useLocationCounts(): LocationCounts | undefined {
  const queryClient = useQueryClient();
  const { registerHandlers } = useOrchestrationPublish();
  const locationCountsLoadEnabled = useStartupBypassEnabled('locationCounts');
  const catalogReady = useCatalogReady();
  const readyLoggedRef = useRef(false);
  const bypassLoggedRef = useRef(false);
  const { data, isSuccess } = useQuery({
    queryKey: locationCountsKey,
    queryFn: () => api.getLocationCounts(),
    enabled: locationCountsLoadEnabled && catalogReady,
    staleTime: 30_000,
  });

  useEffect(() => {
    if (locationCountsLoadEnabled || bypassLoggedRef.current) return;
    bypassLoggedRef.current = true;
    bootMark('renderer:location-counts-ready', { bypassed: true });
    noteAppLoadBypassed('locationCounts');
  }, [locationCountsLoadEnabled]);

  useEffect(() => {
    if (!locationCountsLoadEnabled || !isSuccess || readyLoggedRef.current) return;
    readyLoggedRef.current = true;
    const locationCount = data ? Object.keys(data).length : 0;
    bootMark('renderer:location-counts-ready', { locations: locationCount });
    noteAppLoadMilestone('locationCounts', { locations: locationCount });
  }, [locationCountsLoadEnabled, isSuccess, data]);

  const invalidateCounts = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: locationCountsKey });
  }, [queryClient]);

  useEffect(() => {
    return registerHandlers({ invalidateLocationCounts: invalidateCounts });
  }, [registerHandlers, invalidateCounts]);

  return data;
}
