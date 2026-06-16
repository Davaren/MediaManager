import type { ReactNode } from 'react';
import type { NavNode, NavPath } from '../app/nav/types';
import { navTitleForPath } from '../app/nav/buildNavTree';
import type { ManagedLocation } from '../shared/types';
import { NavIcon } from './NavIcon';

interface Props {
  nodes: NavNode[];
  path: NavPath;
  locations: ManagedLocation[];
  onBranch: (path: NavPath) => void;
  onLeaf: (node: Extract<NavNode, { kind: 'leaf' }>) => void;
  onBack?: () => void;
  activeLeafId?: string | null;
  locationsPanel?: ReactNode;
  footer?: ReactNode;
}

export default function NavMenuList({
  nodes,
  path,
  locations,
  onBranch,
  onLeaf,
  onBack,
  activeLeafId,
  locationsPanel,
  footer,
}: Props) {
  const title = navTitleForPath(path, locations);

  return (
    <nav className="nav-menu" aria-label="Main navigation">
      <header className="nav-menu-header">
        {onBack ? (
          <>
            <button type="button" className="nav-menu-back" onClick={onBack}>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <path d="M15 18l-6-6 6-6" />
              </svg>
              Back
            </button>
            <div className="nav-menu-subtitle">{title}</div>
          </>
        ) : (
          <div className="nav-menu-brand">
            <div className="nav-menu-logo" aria-hidden>
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="5" width="18" height="14" rx="2" />
                <circle cx="8.5" cy="10.5" r="1.75" />
                <path d="M21 16l-5.5-4.5L9 16" />
              </svg>
            </div>
            <span className="nav-menu-title">{title}</span>
          </div>
        )}
      </header>

      {nodes.length > 0 ? (
        <ul className="nav-menu-list" role="list">
          {nodes.map((item) => {
            const isActive = item.kind === 'leaf' && item.id === activeLeafId;
            return (
              <li key={item.id} className="nav-menu-item">
                <button
                  type="button"
                  className={`nav-menu-btn${isActive ? ' active' : ''}`}
                  onClick={() => {
                    if (item.kind === 'branch') onBranch(item.path);
                    else onLeaf(item);
                  }}
                >
                  <span className="nav-menu-icon" aria-hidden>
                    <NavIcon id={item.id} />
                  </span>
                  <span className="nav-menu-text">
                    <span className="nav-menu-label">{item.label}</span>
                    <span className="nav-menu-desc">{item.description}</span>
                  </span>
                  {item.kind === 'leaf' && item.badge != null && item.badge > 0 ? (
                    <span
                      className={`nav-menu-badge${item.badgeActive ? ' nav-menu-badge--active' : ''}`}
                      aria-label={`${item.badge} pending`}
                    >
                      {item.badge}
                    </span>
                  ) : item.kind === 'leaf' && item.badgeActive ? (
                    <span className="nav-menu-badge nav-menu-badge--active" aria-label="Running">
                      ⟳
                    </span>
                  ) : null}
                  {item.kind === 'branch' ? (
                    <span className="nav-menu-chevron" aria-hidden>
                      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <path d="M9 18l6-6-6-6" />
                      </svg>
                    </span>
                  ) : null}
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}

      {locationsPanel ? <div className="nav-menu-locations">{locationsPanel}</div> : null}

      {footer ? <div className="nav-menu-footer">{footer}</div> : null}
    </nav>
  );
}
