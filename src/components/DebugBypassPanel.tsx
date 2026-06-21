import {
  REFRESH_PUB_ROWS,
  REFRESH_SUB_ROWS,
  STARTUP_BYPASS_ROWS,
} from '../shared/bypassLabels';
import { useRefreshBypassToggles, useStartupBypassToggles } from '../hooks/useBypassToggles';

function BypassGroup({
  title,
  description,
  rows,
  snapshot,
  onToggle,
  onSetAll,
}: {
  title: string;
  description: string;
  rows: Array<{ key: string; label: string; description: string }>;
  snapshot: Record<string, boolean>;
  onToggle: (key: string, skip: boolean) => void;
  onSetAll: (skip: boolean) => void;
}) {
  const allSkipped = rows.every((row) => snapshot[row.key]);
  const noneSkipped = rows.every((row) => !snapshot[row.key]);

  return (
    <div className="settings-card">
      <div className="settings-card-header">
        <h3>{title}</h3>
        <p className="settings-section-desc">{description}</p>
      </div>
      <div className="settings-actions" style={{ marginBottom: '0.75rem' }}>
        <button type="button" className="button-secondary" disabled={allSkipped} onClick={() => onSetAll(true)}>
          Skip all
        </button>
        <button type="button" className="button-secondary" disabled={noneSkipped} onClick={() => onSetAll(false)}>
          Enable all
        </button>
      </div>
      <div className="debug-bypass-list">
        {rows.map((row) => (
          <label key={row.key} className="check-row debug-bypass-row">
            <input
              type="checkbox"
              checked={snapshot[row.key] === true}
              onChange={(e) => onToggle(row.key, e.target.checked)}
            />
            <span>
              <strong>{row.label}</strong>
              <span className="debug-bypass-key">{row.key}</span>
              <span className="settings-section-desc">{row.description}</span>
            </span>
          </label>
        ))}
      </div>
    </div>
  );
}

export default function DebugBypassPanel() {
  const startup = useStartupBypassToggles();
  const refresh = useRefreshBypassToggles();

  return (
    <section className="settings-section" aria-label="Debug bypasses">
      <div className="settings-card">
        <div className="settings-card-header">
          <h3>Load &amp; refresh bypasses</h3>
          <p className="settings-section-desc">
            Development-only toggles to isolate startup loads and reactive refresh paths. Checked =
            skip that path. Startup location/scan bypasses may require an app restart; refresh
            toggles apply immediately.
          </p>
        </div>
      </div>

      <BypassGroup
        title="Startup / bootstrap"
        description="Checked = skip that load at startup (or when queries first enable)."
        rows={STARTUP_BYPASS_ROWS}
        snapshot={startup.snapshot}
        onToggle={(key, skip) => startup.set(key as keyof typeof startup.snapshot, skip)}
        onSetAll={startup.setAll}
      />

      <BypassGroup
        title="Refresh publishers (pub)"
        description="Checked = block event delivery before subscribers run."
        rows={REFRESH_PUB_ROWS}
        snapshot={refresh.snapshot}
        onToggle={(key, skip) => refresh.set(key as keyof typeof refresh.snapshot, skip)}
        onSetAll={(skip) => {
          for (const row of REFRESH_PUB_ROWS) refresh.set(row.key, skip);
        }}
      />

      <BypassGroup
        title="Refresh subscribers (sub)"
        description="Checked = skip that handler when a refresh event fires."
        rows={REFRESH_SUB_ROWS}
        snapshot={refresh.snapshot}
        onToggle={(key, skip) => refresh.set(key as keyof typeof refresh.snapshot, skip)}
        onSetAll={(skip) => {
          for (const row of REFRESH_SUB_ROWS) refresh.set(row.key, skip);
        }}
      />
    </section>
  );
}
