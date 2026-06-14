import type { ReactNode } from 'react';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
  className?: string;
  panelClassName?: string;
}

export default function Dialog({
  open,
  onClose,
  title,
  children,
  className,
  panelClassName,
}: Props) {
  if (!open) return null;

  return (
    <div
      className={['dialog-backdrop', className].filter(Boolean).join(' ')}
      onClick={onClose}
      role="presentation"
    >
      <div
        className={['dialog-panel', panelClassName].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
      >
        {title ? <h3>{title}</h3> : null}
        {children}
      </div>
    </div>
  );
}
