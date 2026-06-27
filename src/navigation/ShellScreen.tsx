import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { NavigationIndependentTree, NavigationContainer } from '@react-navigation/native';
import { useAppSession } from '../context/AppSessionContext';
import { useBackgroundTaskState } from '../context/BackgroundTasks';
import { buildNavTree } from '@shell/nav/buildNavTree';
import type { NavAction, NavPath } from '@shell/nav/types';
import { navigateFromAction } from './navigateFromAction';
import NavMenuList from './NavMenuList';
import BrowseLocationsSection from './BrowseLocationsSection';
import ContentStackNavigator from './ContentStackNavigator';
import { contentNavigationRef, desktopMenuPathRef, desktopSetMenuPathRef } from './navigationRef';
import { DesktopNavContext } from './DesktopNavContext';
import { useResize } from '../hooks/useResize';
import { loadLayoutPrefs, updateLayoutPrefs } from '../shared/layoutPrefs';
import ResizeHandle from '../components/ResizeHandle';
import { useViewport } from '../hooks/useViewport';
import { shouldIgnoreAppShortcuts } from '../keyboard';
import { registerDebugPanel, unregisterDebugPanel } from './debugPanelRef';

const DebugSidebar = lazy(() => import('../components/DebugSidebar'));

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
  const { locations, reviewBadgeCount, activeNavLeafId } = useAppSession();
  const { visibleTasks, runningTasks } = useBackgroundTaskState();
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
      const debugShortcut =
        (e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'd';
      if (debugOpenRef.current && (e.key === 'Escape' || debugShortcut)) {
        e.preventDefault();
        closeDebugPanel();
        return;
      }
      if (shouldIgnoreAppShortcuts(e)) return;
      if (debugShortcut) {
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
        tasks: visibleTasks.length,
        tasksRunning: runningTasks.length,
      }),
    [locations, menuPath, reviewBadgeCount, visibleTasks.length, runningTasks.length],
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
        <main className="shell-content">
          <div className="shell-content-stack">
            <NavigationIndependentTree>
              <NavigationContainer ref={contentNavigationRef}>
                <ContentStackNavigator />
              </NavigationContainer>
            </NavigationIndependentTree>
          </div>
        </main>
        {import.meta.env.DEV && debugOpen && (
          <Suspense fallback={null}>
            <DebugSidebar onClose={closeDebugPanel} />
          </Suspense>
        )}
      </div>
    </DesktopNavContext.Provider>
  );
}
