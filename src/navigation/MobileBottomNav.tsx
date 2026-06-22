import { ROOT_NAV_ITEMS } from '../app/nav/descriptions';
import { useAppSession } from '../context/AppSessionContext';
import { useBackgroundTaskState } from '../context/BackgroundTasks';
import { NavIcon } from './NavIcon';
import { navigateToRootSection } from './navigateFromAction';
import { useActiveRootNav } from './useActiveRootNav';

export default function MobileBottomNav() {
  const active = useActiveRootNav();
  const { reviewBadgeCount } = useAppSession();
  const { visibleTasks, runningTasks } = useBackgroundTaskState();
  const tasksRunning = runningTasks.length > 0;
  const tasksBadgeCount = visibleTasks.length;

  return (
    <nav className="mobile-bottom-nav" aria-label="Main navigation">
      {ROOT_NAV_ITEMS.map((item) => {
        const isActive = active === item.id;
        const badge =
          item.id === 'people'
            ? reviewBadgeCount
            : item.id === 'tasks'
              ? tasksBadgeCount
              : 0;
        const badgeActive = item.id === 'tasks' && tasksRunning;

        return (
          <button
            key={item.id}
            type="button"
            className={`mobile-bottom-nav-item${isActive ? ' active' : ''}`}
            aria-current={isActive ? 'page' : undefined}
            onClick={() => navigateToRootSection(item.id)}
          >
            <span className="mobile-bottom-nav-icon" aria-hidden>
              <NavIcon id={item.id} />
            </span>
            <span className="mobile-bottom-nav-label">{item.label}</span>
            {badge > 0 ? (
              <span className="mobile-bottom-nav-badge" aria-label={`${badge} pending`}>
                {badge > 99 ? '99+' : badge}
              </span>
            ) : badgeActive ? (
              <span className="mobile-bottom-nav-badge mobile-bottom-nav-badge--active" aria-label="Running">
                ⟳
              </span>
            ) : null}
          </button>
        );
      })}
    </nav>
  );
}
