import { createContext, useContext } from 'react';
import type { ReactNode } from 'react';
import type { LocationScopePanelProps } from '../components/LocationScopePanel';
import type { BackgroundTask, ManagedLocation } from '../shared/types';

export interface AppSessionContextValue {
  locations: ManagedLocation[];
  reviewBadgeCount: number;
  tasksBadgeCount: number;
  activeNavLeafId: string | null;
  setContentNavLeafId: (id: string | null) => void;
  locationPanelProps: LocationScopePanelProps;
  setLocationFilter: (id: string) => void;
  resumeTaskId: string | null;
  clearResumeTask: () => void;
  handleViewTask: (task: BackgroundTask) => void;
  /** Screen content nodes keyed by route */
  renderLibrary: (params: { locationId?: string; title?: string }) => ReactNode;
  renderPeople: (params: { tab?: string; personId?: string }) => ReactNode;
  renderTool: (tool: string) => ReactNode;
  renderSettings: (section: string) => ReactNode;
  renderTasks: () => ReactNode;
  renderPhoneBrowser: (params: Record<string, unknown>) => ReactNode;
  canGoBack: boolean;
  onNavBack: () => void;
}

const AppSessionContext = createContext<AppSessionContextValue | null>(null);

export function AppSessionProvider({
  value,
  children,
}: {
  value: AppSessionContextValue;
  children: React.ReactNode;
}) {
  return <AppSessionContext.Provider value={value}>{children}</AppSessionContext.Provider>;
}

export function useAppSession(): AppSessionContextValue {
  const ctx = useContext(AppSessionContext);
  if (!ctx) throw new Error('useAppSession must be used within AppSessionProvider');
  return ctx;
}
