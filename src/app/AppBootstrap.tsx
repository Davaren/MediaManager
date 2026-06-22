import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { checkApiHealth } from '../httpApiClient';
import { api } from '../api';
import { isBrowser } from '../platform';
import { useSettingsQuery } from '../hooks/useSettingsQuery';
import { useStartupBypassEnabled } from '../hooks/useBypassToggles';
import type { Settings, ThemePreference } from '../shared/types';
import { AppBootstrapProvider, type AppBootstrapContextValue } from './AppBootstrapContext';
import { bootMark, bootMarkOnce } from '../shared/bootLog';
import { noteAppLoadBypassed, noteAppLoadMilestone } from './appLoadLog';

export interface AppBootstrapProps {
  children: React.ReactNode;
}

export default function AppBootstrap({ children }: AppBootstrapProps) {
  const queryClient = useQueryClient();
  const [apiConnected, setApiConnected] = useState(!isBrowser());
  const [platformReady, setPlatformReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      if (api.isReady) {
        await api.isReady();
        if (!cancelled) bootMark('renderer:ipc-ready');
      }
      if (!cancelled) {
        bootMark('renderer:platform-ready');
        setPlatformReady(true);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const settingsLoadEnabled = useStartupBypassEnabled('settings');
  const settingsEnabled = platformReady && (!isBrowser() || apiConnected) && settingsLoadEnabled;
  const settingsQuery = useSettingsQuery(settingsEnabled);
  const {
    data: settings,
    updateSettings,
    invalidate: invalidateSettings,
    isFetching: settingsFetching,
    isSuccess: settingsSuccess,
  } = settingsQuery;
  const settingsFetchStartedRef = useRef(false);
  const settingsReadyLoggedRef = useRef(false);

  useEffect(() => {
    if (!settingsLoadEnabled) {
      if (!settingsReadyLoggedRef.current) {
        settingsReadyLoggedRef.current = true;
        bootMark('renderer:settings-ready', { bypassed: true });
        noteAppLoadBypassed('settings');
      }
      return;
    }
    if (settingsFetching && !settingsFetchStartedRef.current) {
      settingsFetchStartedRef.current = true;
      bootMark('renderer:settings-fetch-start');
    }
  }, [settingsLoadEnabled, settingsFetching]);

  useEffect(() => {
    if (!settingsLoadEnabled || !settingsSuccess || settingsReadyLoggedRef.current) return;
    settingsReadyLoggedRef.current = true;
    bootMark('renderer:settings-ready', {
      locations: settings?.locations.length ?? 0,
    });
    noteAppLoadMilestone('settings', {
      locations: settings?.locations.length ?? 0,
    });
  }, [settingsLoadEnabled, settingsSuccess, settings?.locations.length]);

  const setSettings = useCallback(
    (value: Settings | ((prev: Settings) => Settings)) => {
      if (typeof value === 'function') {
        updateSettings(value);
      } else {
        queryClient.setQueryData(['settings'], value);
      }
    },
    [updateSettings, queryClient],
  );

  useEffect(() => {
    if (!isBrowser()) return;
    let cancelled = false;
    const check = async () => {
      const ok = await checkApiHealth();
      if (!cancelled) {
        if (ok) bootMarkOnce('renderer:api-health-connected');
        setApiConnected(ok);
      }
    };
    void check();
    const interval = setInterval(check, 5000);
    return () => {
      cancelled = true;
      clearInterval(interval);
    };
  }, []);

  const theme: ThemePreference = settings?.theme ?? 'system';
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const resolved = theme === 'system' ? (mq.matches ? 'dark' : 'light') : theme;
      document.documentElement.dataset.theme = resolved;
    };
    apply();
    mq.addEventListener('change', apply);
    return () => mq.removeEventListener('change', apply);
  }, [theme]);

  const value = useMemo<AppBootstrapContextValue>(
    () => ({
      apiConnected,
      settingsEnabled,
      settings,
      theme,
      updateSettings,
      invalidateSettings,
      setSettings,
    }),
    [
      apiConnected,
      settingsEnabled,
      settings,
      theme,
      updateSettings,
      invalidateSettings,
      setSettings,
    ],
  );

  return <AppBootstrapProvider value={value}>{children}</AppBootstrapProvider>;
}
