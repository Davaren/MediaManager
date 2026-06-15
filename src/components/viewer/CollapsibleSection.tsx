import type { ReactNode } from 'react';

interface Props {
  title: string;
  collapsed: boolean;
  onToggle: () => void;
  children: ReactNode;
  className?: string;
  actions?: ReactNode;
}

export default function CollapsibleSection({
  title,
  collapsed,
  onToggle,
  children,
  className,
  actions,
}: Props) {
  return (
    <section className={['viewer-section', className].filter(Boolean).join(' ')}>
      <div className="viewer-section-header">
        <button type="button" className="viewer-section-toggle" onClick={onToggle} aria-expanded={!collapsed}>
          <span className="viewer-section-chevron">{collapsed ? '▸' : '▾'}</span>
          <span className="viewer-section-title">{title}</span>
        </button>
        {actions}
      </div>
      {!collapsed && <div className="viewer-section-body">{children}</div>}
    </section>
  );
}
