import { DebugBypassPanel } from '@modules/settings';

interface Props {
  onClose: () => void;
}

export default function DebugSidebar({ onClose }: Props) {
  return (
    <div
      className="debug-panel-overlay"
      role="dialog"
      aria-modal="true"
      aria-label="Debug configuration"
    >
      <header className="debug-panel-header">
        <div className="debug-panel-header-text">
          <h2 className="debug-panel-title">Debug</h2>
          <p className="debug-panel-hint">
            Modular startup, orchestration, and layout reference · Ctrl+Shift+D or Esc to close
          </p>
        </div>
        <button
          type="button"
          className="icon-button"
          onClick={onClose}
          aria-label="Close debug panel"
          title="Close debug panel (Esc)"
        >
          ✕
        </button>
      </header>
      <div className="debug-panel-body settings-page-scroll">
        <DebugBypassPanel />
      </div>
    </div>
  );
}
