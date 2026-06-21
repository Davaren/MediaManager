import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationIndependentTree, NavigationContainer } from '@react-navigation/native';
import { useAppSession } from '../context/AppSessionContext';
import { useBackgroundTaskState } from '../context/BackgroundTasks';
import { buildNavTree } from '../app/nav/buildNavTree';
import type { NavAction, NavPath } from '../app/nav/types';
import { navigateFromAction } from './navigateFromAction';
import NavMenuList from './NavMenuList';
import BrowseLocationsSection from './BrowseLocationsSection';
import ContentStackNavigator from './ContentStackNavigator';
import { contentNavigationRef, desktopMenuPathRef, desktopSetMenuPathRef } from './navigationRef';
import { DesktopNavContext } from './DesktopNavContext';
import { useResize } from '../hooks/useResize';
import {
  DEBUG_PANEL_MAX_WIDTH,
  DEBUG_PANEL_MIN_WIDTH,
  loadLayoutPrefs,
  updateLayoutPrefs,
} from '../shared/layoutPrefs';
import ResizeHandle from '../components/ResizeHandle';
import DebugSidebar from '../components/DebugSidebar';
import { useViewport } from '../hooks/useViewport';
import { shouldIgnoreAppShortcuts } from '../keyboard';
import { registerDebugPanel, unregisterDebugPanel } from './debugPanelRef';

function navigateDesktopContent(action: NavAction): void {
  const run = () => {
    if (!contentNavigationRef.isReady()) return false;
    navigateFromAction(contentNavigationRef as never, action, { desktop: true });
    return true;
  };
  if (run()) return;
  let attempts = 0;
  const retry = () => {
    if (run() || ++attempts >= 24) return;
    window.requestAnimationFrame(retry);
  };
  window.requestAnimationFrame(retry);
}

export default function ShellScreen() {
  const { locations, reviewBadgeCount, tasksBadgeCount, activeNavLeafId } = useAppSession();
  const { runningTasks } = useBackgroundTaskState();
  const [menuPath, setMenuPath] = useState<NavPath>([]);
  const [debugOpen, setDebugOpen] = useState(
    () => import.meta.env.DEV && loadLayoutPrefs().debugPanelOpen,
  );
  const debugOpenRef = useRef(debugOpen);
  debugOpenRef.current = debugOpen;
  const { layout } = useViewport();
  const showResizeHandle = layout === 'desktop';

  const sidebarResize = useResize({
    initial: loadLayoutPrefs().sidebarWidth,
    min: 200,
    max: 480,
    axis: 'horizontal',
    onCommit: (sidebarWidth) => updateLayoutPrefs({ sidebarWidth }),
  });

  const debugResize = useResize({
    initial: loadLayoutPrefs().debugPanelWidth,
    min: DEBUG_PANEL_MIN_WIDTH,
    max: DEBUG_PANEL_MAX_WIDTH,
    axis: 'horizontal',
    onCommit: (debugPanelWidth) => updateLayoutPrefs({ debugPanelWidth }),
  });

  const setDebugPanelOpen = useCallback((open: boolean) => {
    setDebugOpen(open);
    updateLayoutPrefs({ debugPanelOpen: open });
  }, []);

  const openDebugPanel = useCallback(() => setDebugPanelOpen(true), [setDebugPanelOpen]);
  const closeDebugPanel = useCallback(() => setDebugPanelOpen(false), [setDebugPanelOpen]);
  const toggleDebugPanel = useCallback(
    () => setDebugPanelOpen(!debugOpenRef.current),
    [setDebugPanelOpen],
  );

  useEffect(() => {
    if (!import.meta.env.DEV) return undefined;
    registerDebugPanel({
      open: openDebugPanel,
      close: closeDebugPanel,
      toggle: toggleDebugPanel,
      isOpen: () => debugOpenRef.current,
    });
    const onKeyDown = (e: KeyboardEvent) => {
      if (shouldIgnoreAppShortcuts(e)) return;
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        toggleDebugPanel();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      unregisterDebugPanel();
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [openDebugPanel, closeDebugPanel, toggleDebugPanel]);

  const nodes = useMemo(
    () =>
      buildNavTree(locations, menuPath, {
        review: reviewBadgeCount,
        tasks: tasksBadgeCount,
        tasksRunning: runningTasks.length,
      }),
    [locations, menuPath, reviewBadgeCount, tasksBadgeCount, runningTasks.length],
  );

  const handleBranch = useCallback((path: NavPath) => {
    setMenuPath(path);
  }, []);

  useEffect(() => {
    desktopMenuPathRef.current = menuPath;
  }, [menuPath]);

  useEffect(() => {
    desktopSetMenuPathRef.current = setMenuPath;
    return () => {
      desktopSetMenuPathRef.current = null;
    };
  }, []);

  const handleBack = useCallback(() => {
    setMenuPath((p) => p.slice(0, -1));
  }, []);

  const handleLeaf = useCallback(
    (node: Extract<(typeof nodes)[number], { kind: 'leaf' }>) => {
      navigateDesktopContent(node.action);
    },
    [],
  );

  const desktopNavValue = useMemo(
    () => ({
      menuPath,
      setMenuPath,
      activeContentRoute: null,
    }),
    [menuPath],
  );

  return (
    <DesktopNavContext.Provider value={desktopNavValue}>
      <div className="shell-screen">
        <div className="nav-sidebar-wrap" style={{ width: sidebarResize.size }}>
          <aside className="nav-sidebar">
            <NavMenuList
              nodes={nodes}
              path={menuPath}
              locations={locations}
              onBranch={handleBranch}
              onLeaf={handleLeaf}
              onBack={menuPath.length > 0 ? handleBack : undefined}
              activeLeafId={activeNavLeafId}
              locationsPanel={
                menuPath[0] === 'browse' && menuPath.length === 1 ? (
                  <BrowseLocationsSection />
                ) : undefined
              }
            />
          </aside>
          {showResizeHandle && (
            <ResizeHandle
              axis="horizontal"
              edge="end"
              label="Resize navigation panel"
              onPointerDown={sidebarResize.onPointerDown}
            />
          )}
        </div>
        <main className={`shell-content${debugOpen ? ' shell-content--debug-open' : ''}`}>
          {import.meta.env.DEV && debugOpen && (
            <div className="debug-sidebar-wrap" style={{ width: debugResize.size }}>
              <DebugSidebar onClose={closeDebugPanel} />
              {showResizeHandle && (
                <ResizeHandle
                  axis="horizontal"
                  edge="end"
                  label="Resize debug panel"
                  onPointerDown={debugResize.onPointerDown}
                />
              )}
            </div>
          )}
          <div className="shell-content-stack">
            <NavigationIndependentTree>
              <NavigationContainer ref={contentNavigationRef}>
                <ContentStackNavigator />
              </NavigationContainer>
            </NavigationIndependentTree>
          </div>
        </main>
      </div>
    </DesktopNavContext.Provider>
  );
}
