import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useCallback, useEffect } from 'react';
import { api } from '../api';
import type { Settings } from '../shared/types';

export function useSettingsQuery(enabled = true) {
  const queryClient = useQueryClient();

  const query = useQuery({
    queryKey: ['settings'],
    queryFn: () => api.getSettings(),
    enabled,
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
