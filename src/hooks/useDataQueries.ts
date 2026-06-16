import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback } from 'react';
import { api } from '../api';

export function usePeopleQuery(enabled = true) {
  return useQuery({
    queryKey: ['people'],
    queryFn: () => api.listPeople(),
    enabled,
    staleTime: 60_000,
  });
}

export function useInvalidatePeopleQuery() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['people'] });
  }, [queryClient]);
}

export function useReviewStatsQuery(enabled = true) {
  return useQuery({
    queryKey: ['reviewStats'],
    queryFn: () => api.getReviewQueueStats(),
    enabled,
    staleTime: 15_000,
  });
}

export function useInvalidateReviewStatsQuery() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['reviewStats'] });
  }, [queryClient]);
}

export function useAiStatusQuery(enabled = true) {
  return useQuery({
    queryKey: ['aiStatus'],
    queryFn: async () => {
      const [caption, models] = await Promise.all([
        api.getCaptionProviderStatus(),
        api.getModelInstallStatus(),
      ]);
      return { caption, models };
    },
    enabled,
    staleTime: 60_000,
  });
}

export type { Person, ReviewQueueStats } from '../shared/types';
