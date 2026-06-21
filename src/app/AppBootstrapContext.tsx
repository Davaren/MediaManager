import { createContext, useContext } from 'react';
import type { Settings, ThemePreference } from '../shared/types';
import type { UseQueryResult } from '@tanstack/react-query';

export interface AppBootstrapContextValue {
  apiConnected: boolean;
  settingsEnabled: boolean;
  settings: Settings | undefined;
  settingsQuery: UseQueryResult<Settings, Error>;
  theme: ThemePreference;
  syncPhotos?: (sinceRevision?: number) => Promise<unknown>;
  updateSettings: (
    patch: Partial<Settings> | ((prev: Settings) => Settings),
  ) => void;
  invalidateSettings: () => void;
  setSettings: (
    value: Settings | ((prev: Settings) => Settings),
  ) => void;
}

const AppBootstrapContext = createContext<AppBootstrapContextValue | null>(null);

export function AppBootstrapProvider({
  value,
  children,
}: {
  value: AppBootstrapContextValue;
  children: React.ReactNode;
}) {
  return <AppBootstrapContext.Provider value={value}>{children}</AppBootstrapContext.Provider>;
}

export function useAppBootstrap(): AppBootstrapContextValue {
  const ctx = useContext(AppBootstrapContext);
  if (!ctx) throw new Error('useAppBootstrap must be used within AppBootstrapProvider');
  return ctx;
}
