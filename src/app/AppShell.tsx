import type { ReactNode } from 'react';
import { AppSessionProvider, type AppSessionContextValue } from '../context/AppSessionContext';
import NavigationRoot from '../navigation/NavigationRoot';
import RunningTasksBar from '../components/RunningTasksBar';
import { isBrowser } from '../platform';
import { useEffect } from 'react';
import { markShellPaint } from './bootMetrics';

export interface AppShellProps {
  sessionValue: AppSessionContextValue;
  viewportLayout: string;
  touchPrimary: boolean;
  apiConnected: boolean;
  apiBannerDismissed: boolean;
  onDismissApiBanner: () => void;
  children?: ReactNode;
}

export default function AppShell({
  sessionValue,
  viewportLayout,
  touchPrimary,
  apiConnected,
  apiBannerDismissed,
  onDismissApiBanner,
  children,
}: AppShellProps) {
  useEffect(() => {
    markShellPaint();
  }, []);

  return (
    <div
      className="app-shell"
      data-layout={viewportLayout}
      data-touch={touchPrimary ? 'true' : 'false'}
    >
      <a href="#main-content" className="skip-link">
        Skip to main content
      </a>
      {isBrowser() && !apiConnected && !apiBannerDismissed && (
        <div className="api-connection-banner" role="status">
          <span>
            Cannot reach the Media Manager server. Start it with{' '}
            <code>npm run dev:web</code> or <code>npm run dev:server</code>, then refresh.
          </span>
          <button
            type="button"
            className="api-connection-banner-dismiss"
            aria-label="Dismiss connection notice"
            onClick={onDismissApiBanner}
          >
            ✕
          </button>
        </div>
      )}
      <AppSessionProvider value={sessionValue}>
        <div className="app navigation-host">
          <NavigationRoot />
        </div>
        <RunningTasksBar />
      </AppSessionProvider>
      {children}
    </div>
  );
}
