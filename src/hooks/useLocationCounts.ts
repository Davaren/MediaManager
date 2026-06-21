import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api } from '../api';
import { useBackgroundTaskActions } from '../context/BackgroundTasks';
import { usePhotoChangeEffect } from '../context/PhotoChangeCoordinator';
import type { LocationCounts } from '../shared/types';

import { bypassStartupLocationCounts } from '../shared/startupBypass';

export const locationCountsKey = ['locations', 'counts'] as const;

export function useLocationCounts(): LocationCounts | undefined {
  const queryClient = useQueryClient();
  const { findTask } = useBackgroundTaskActions();
  const { data } = useQuery({
    queryKey: locationCountsKey,
    queryFn: () => api.getLocationCounts(),
    enabled: !bypassStartupLocationCounts(),
    staleTime: 30_000,
  });

  const invalidateCounts = useCallback(() => {
    if (findTask('source-scan', 'running')) return;
    void queryClient.invalidateQueries({ queryKey: locationCountsKey });
  }, [queryClient, findTask]);

  usePhotoChangeEffect(invalidateCounts, 1500);

  return data;
}
