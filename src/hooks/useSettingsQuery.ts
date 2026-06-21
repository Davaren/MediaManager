import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { api } from '../api';
import { useStartupBypassEnabled } from './useBypassToggles';
import { bypassRefresh } from '../shared/refreshBypass';
import type { Settings } from '../shared/types';

export function useSettingsQuery(enabled = true) {
  const queryClient = useQueryClient();
  const settingsLoadEnabled = useStartupBypassEnabled('settings');
  const queryEnabled = enabled && settingsLoadEnabled;

  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.getSettings(),
    enabled: queryEnabled,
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
    const unsub = api.onSettingsChanged?.(() => {
      if (bypassRefresh('settingsChangedPub') || bypassRefresh('settings')) return;
      void queryClient.invalidateQueries({ queryKey: ['settings'] });
    });
    return () => unsub?.();
  }, [queryClient]);

  return { ...query, updateSettings, invalidate };
}

export function useInvalidatePhotosQuery() {
  const queryClient = useQueryClient();
  return useCallback(() => {
    void queryClient.invalidateQueries({ queryKey: ['photos'] });
  }, [queryClient]);
}
