import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { api } from '../api';
import { useBackgroundTasks } from '../context/BackgroundTasks';
import type { LocationCounts } from '../shared/types';

export const locationCountsKey = ['locations', 'counts'] as const;

export function useLocationCounts(): LocationCounts | undefined {
  const queryClient = useQueryClient();
  const { findTask } = useBackgroundTasks();
  const { data } = useQuery({
    queryKey: locationCountsKey,
    queryFn: () => api.getLocationCounts(),
    staleTime: 30_000,
  });

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    const unsub = api.onPhotosChanged(() => {
      if (findTask('source-scan', 'running')) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => {
        timer = null;
        void queryClient.invalidateQueries({ queryKey: locationCountsKey });
      }, 1500);
    });
    return () => {
      unsub();
      if (timer) clearTimeout(timer);
    };
  }, [queryClient, findTask]);

  return data;
}
