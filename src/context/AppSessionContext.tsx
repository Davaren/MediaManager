import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { LocationScopePanelProps } from '../components/LocationScopePanel';
import type { BackgroundTask, ManagedLocation } from '../shared/types';

/** Stable session callbacks — safe to subscribe from settings and other long-lived views. */
export interface AppSessionActions {
  setContentNavLeafId: (id: string | null) => void;
  setLocationFilter: (id: string) => void;
  clearResumeTask: () => void;
  handleViewTask: (task: BackgroundTask) => void;
  onNavBack: () => void;
}

/** Volatile session data and render props — changes during scans, library sync, etc. */
export interface AppSessionState {
  locations: ManagedLocation[];
  reviewBadgeCount: number;
  activeNavLeafId: string | null;
  locationPanelProps: LocationScopePanelProps;
  resumeTaskId: string | null;
  canGoBack: boolean;
  renderLibrary: (params: { locationId?: string; title?: string }) => ReactNode;
  renderPeople: (params: { tab?: string; personId?: string }) => ReactNode;
  renderTool: (tool: string) => ReactNode;
  renderTasks: () => ReactNode;
  renderPhoneBrowser: (params: Record<string, unknown>) => ReactNode;
}

export type AppSessionContextValue = AppSessionActions & AppSessionState;

const AppSessionActionsContext = createContext<AppSessionActions | null>(null);
const AppSessionStateContext = createContext<AppSessionState | null>(null);

export function AppSessionProvider({
  actions,
  state,
  children,
}: {
  actions: AppSessionActions;
  state: AppSessionState;
  children: React.ReactNode;
}) {
  return (
    <AppSessionActionsContext.Provider value={actions}>
      <AppSessionStateContext.Provider value={state}>{children}</AppSessionStateContext.Provider>
    </AppSessionActionsContext.Provider>
  );
}

export function useAppSessionActions(): AppSessionActions {
  const ctx = useContext(AppSessionActionsContext);
  if (!ctx) throw new Error('useAppSessionActions must be used within AppSessionProvider');
  return ctx;
}

export function useAppSessionState(): AppSessionState {
  const ctx = useContext(AppSessionStateContext);
  if (!ctx) throw new Error('useAppSessionState must be used within AppSessionProvider');
  return ctx;
}

export function useAppSession(): AppSessionContextValue {
  return { ...useAppSessionActions(), ...useAppSessionState() };
}
