import { useCallback } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '../api';
import type { Settings } from '../shared/types';
import { useSettingsQuery } from './useSettingsQuery';

type SettingsPatch = Partial<Settings> | ((prev: Settings) => Settings);

/** Consistent settings mutation with automatic React Query cache updates. */
export function useSettingsMutation() {
  const queryClient = useQueryClient();
  const { updateSettings } = useSettingsQuery();

  const patchCache = useCallback(
    (patch: SettingsPatch) => {
      if (typeof patch === 'function') {
        updateSettings(patch);
      } else {
        queryClient.setQueryData<Settings>(['settings'], (prev) =>
          prev ? { ...prev, ...patch } : prev,
        );
      }
    },
    [queryClient, updateSettings],
  );

  const replaceCache = useCallback(
    (settings: Settings) => {
      queryClient.setQueryData(['settings'], settings);
    },
    [queryClient],
  );

  const updateTheme = useCallback(
    async (theme: Settings['theme']) => {
      const settings = await api.setTheme(theme);
      replaceCache(settings);
      return settings;
    },
    [replaceCache],
  );

  const updateAiSettings = useCallback(
    async (partial: Partial<Settings['ai']>) => {
      const settings = await api.updateAiSettings(partial);
      replaceCache(settings);
      return settings;
    },
    [replaceCache],
  );

  return {
    patchCache,
    replaceCache,
    updateTheme,
    updateAiSettings,
  };
}
