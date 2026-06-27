import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { api } from '../api';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import { useStartupBypassEnabled } from './useBypassToggles';
import { registerSettingsOrchestration } from '../modules/settings';
import type { Settings } from '../shared/types';

export function useSettingsQuery(enabled = true) {
  const queryClient = useQueryClient();
  const { registerHandlers } = useOrchestrationPublish();
  const settingsLoadEnabled = useStartupBypassEnabled('settings');
  const queryEnabled = enabled && settingsLoadEnabled;

  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.getSettings(),
    enabled: queryEnabled,
    placeholderData: keepPreviousData,
  });

  const updateSettings = useCallback(
    (patch: Partial<Settings> | ((prev: Settings) => Settings)) => {
      queryClient.setQueryData<Settings>(['settings'], (prev) => {
        if (!prev) return prev;
        return typeof patch === 'function' ? patch(prev) : { ...prev, ...patch };
      });
    },
    [queryClient],
  );

  const invalidate = useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['settings'] });
  }, [queryClient]);

  useEffect(() => {
    return registerSettingsOrchestration({
      api,
      queryClient,
      registerHandlers,
    });
  }, [registerHandlers, queryClient]);

  return { ...query, updateSettings, invalidate };
}

export function useInvalidatePhotosQuery() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['photos'] });
  }, [queryClient]);
}
