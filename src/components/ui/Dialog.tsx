import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';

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
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({ open, onClose, panelRef, trapTab: true });

  if (!open) return null;

  return createPortal(
    <div
      className={['dialog-backdrop', 'editor-dialog-backdrop', className].filter(Boolean).join(' ')}
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={panelRef}
        className={['dialog-panel', 'editor-dialog', panelClassName].filter(Boolean).join(' ')}
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
        onClick={(e) => e.stopPropagation()}
      >
        {title ? <h3 id={titleId}>{title}</h3> : null}
        {children}
      </div>
    </div>,
    document.body,
  );
}
