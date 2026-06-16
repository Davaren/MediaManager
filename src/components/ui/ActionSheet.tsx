import { useId, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useModalFocusTrap } from '../../hooks/useModalFocusTrap';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  children: ReactNode;
}

export default function ActionSheet({ open, onClose, title, children }: Props) {
  const titleId = useId();
  const panelRef = useRef<HTMLDivElement>(null);

  useModalFocusTrap({ open, onClose, panelRef, trapTab: false, lockBodyScroll: true });

  if (!open) return null;

  return createPortal(
    <div className="action-sheet" role="presentation">
      <button type="button" className="action-sheet-backdrop" aria-label="Close" onClick={onClose} />
      <div
        ref={panelRef}
        className="action-sheet-panel"
        role="dialog"
        aria-modal="true"
        aria-labelledby={title ? titleId : undefined}
        tabIndex={-1}
      >
        {title && (
          <div className="action-sheet-header">
            <h2 id={titleId}>{title}</h2>
            <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
              ✕
            </button>
          </div>
        )}
        <div className="action-sheet-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

export function ActionSheetButton({
  children,
  onClick,
  variant = 'default',
}: {
  children: ReactNode;
  onClick: () => void;
  variant?: 'default' | 'danger';
}) {
  return (
    <button
      type="button"
      className={`action-sheet-item${variant === 'danger' ? ' action-sheet-item--danger' : ''}`}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
