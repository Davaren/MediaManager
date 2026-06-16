import { useEffect } from 'react';
import BackgroundTasksPanel from './BackgroundTasksPanel';
import type { BackgroundTask } from '../shared/types';

interface Props {
  open: boolean;
  onClose: () => void;
  onViewTask?: (task: BackgroundTask) => void;
}

export default function BackgroundTasksDrawer({ open, onClose, onViewTask }: Props) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="tasks-drawer" role="dialog" aria-modal="true" aria-label="Background tasks">
      <button type="button" className="tasks-drawer-backdrop" aria-label="Close" onClick={onClose} />
      <div className="tasks-drawer-panel">
        <div className="tasks-drawer-header">
          <h2>Background tasks</h2>
          <button type="button" className="icon-button" aria-label="Close" onClick={onClose}>
            ✕
          </button>
        </div>
        <BackgroundTasksPanel
          onViewTask={(task) => {
            onClose();
            onViewTask?.(task);
          }}
        />
      </div>
    </div>
  );
}
