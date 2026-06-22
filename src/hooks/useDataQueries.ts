import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect, useRef } from 'react';
import { api } from '../api';
import { useStartupBypassEnabled } from './useBypassToggles';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadSecondary } from '../app/appLoadLog';

type UsePeopleQueryOptions =
  | boolean
  | {
      enabled?: boolean;
      /** Indexed photo counts and thumbnail sampling (People panel). Off by default elsewhere. */
      fullStats?: boolean;
    };

function resolvePeopleQueryOptions(options: UsePeopleQueryOptions = true) {
  if (typeof options === 'boolean') {
    return { enabled: options, fullStats: false };
  }
  return { enabled: options.enabled ?? true, fullStats: options.fullStats ?? false };
}

export function usePeopleQuery(options: UsePeopleQueryOptions = true) {
  const { enabled, fullStats } = resolvePeopleQueryOptions(options);
  const peopleLoadEnabled = useStartupBypassEnabled('people');
  const queryEnabled = enabled && peopleLoadEnabled;

  const basicQuery = useQuery({
    queryKey: ['people', 'basic'],
    queryFn: () => api.listPeopleBasic(),
    enabled: queryEnabled,
    staleTime: 60_000,
    retry: 2,
  });

  const fullQuery = useQuery({
    queryKey: ['people'],
    queryFn: () => api.listPeople(),
    enabled: queryEnabled && fullStats,
    staleTime: 60_000,
    retry: 2,
  });

  const data = fullQuery.data ?? basicQuery.data;
  const isLoadingStats = fullStats && !!basicQuery.data && fullQuery.isFetching && !fullQuery.data;

  return {
    ...fullQuery,
    data,
    isLoading: !data && basicQuery.isLoading,
    isFetching: basicQuery.isFetching || (fullStats && fullQuery.isFetching),
    isError: basicQuery.isError || (fullStats && fullQuery.isError && !basicQuery.data),
    error: basicQuery.error ?? fullQuery.error,
    isLoadingStats,
    refetch: async () => {
      const tasks = [basicQuery.refetch()];
      if (fullStats) tasks.push(fullQuery.refetch());
      await Promise.all(tasks);
    },
  };
}

export function useInvalidatePeopleQuery() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['people', 'basic'] });
    void queryClient.invalidateQueries({ queryKey: ['people'], exact: true });
  }, [queryClient]);
}

export function useReviewStatsQuery(enabled = true) {
  const peopleLoadEnabled = useStartupBypassEnabled('people');
  return useQuery({
    queryKey: ['reviewStats'],
    queryFn: () => api.getReviewQueueStats(),
    enabled: enabled && peopleLoadEnabled,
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
  const aiStatusLoadEnabled = useStartupBypassEnabled('aiStatus');
  const readyLoggedRef = useRef(false);
  const bypassLoggedRef = useRef(false);
  const query = useQuery({
    queryKey: ['aiStatus'],
    queryFn: async () => {
      bootMark('renderer:ai-status-fetch-start');
      const [caption, models] = await Promise.all([
        api.getCaptionProviderStatus(),
        api.getModelInstallStatus(),
      ]);
      return { caption, models };
    },
    enabled: enabled && aiStatusLoadEnabled,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (aiStatusLoadEnabled || bypassLoggedRef.current) return;
    bypassLoggedRef.current = true;
    bootMarkOnce('renderer:ai-status-ready', { bypassed: true });
    noteAppLoadSecondary('ai-status', { bypassed: true });
  }, [aiStatusLoadEnabled]);

  useEffect(() => {
    if (!aiStatusLoadEnabled || !query.isSuccess || readyLoggedRef.current) return;
    readyLoggedRef.current = true;
    bootMark('renderer:ai-status-ready');
    noteAppLoadSecondary('ai-status');
  }, [aiStatusLoadEnabled, query.isSuccess]);

  return query;
}

export type { Person, ReviewQueueStats } from '../shared/types';
