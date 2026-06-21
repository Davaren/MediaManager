import DebugBypassPanel from './DebugBypassPanel';

interface Props {
  onClose: () => void;
}

export default function DebugSidebar({ onClose }: Props) {
  return (
    <aside className="debug-sidebar" aria-label="Debug bypasses">
      <div className="debug-sidebar-header">
        <div className="debug-sidebar-header-text">
          <h2 className="debug-sidebar-title">Debug</h2>
          <p className="debug-sidebar-hint">Ctrl+Shift+D to toggle</p>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Close debug panel"
          title="Close debug panel"
        >
          ✕
        </button>
      </div>
      <div className="debug-sidebar-body">
        <DebugBypassPanel />
      </div>
    </aside>
  );
}
