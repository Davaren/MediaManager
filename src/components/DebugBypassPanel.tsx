import { useMemo } from 'react';
import { STARTUP_BYPASS_ROWS } from '../shared/bypassLabels';
import { useStartupBypassToggles } from '../hooks/useBypassToggles';
import OrchestrationDebugPanel from './OrchestrationDebugPanel';
import SettingsSectionShell from './settings/SettingsSectionShell';
import { settingsScrollPersistence } from './settingsScrollCache';

export const DEBUG_SETTINGS_SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'startup', label: 'Startup' },
  { id: 'orchestration', label: 'Orchestration' },
] as const;

function BypassGroup({
  rows,
  snapshot,
  onToggle,
  onSetAll,
}: {
  rows: Array<{ key: string; label: string; description: string }>;
  snapshot: Record<string, boolean>;
  onToggle: (key: string, skip: boolean) => void;
  onSetAll: (skip: boolean) => void;
}) {
  const allSkipped = rows.every((row) => snapshot[row.key]);
  const noneSkipped = rows.every((row) => !snapshot[row.key]);

  return (
    <div className="settings-card">
      <p className="settings-section-desc">
        Checked = skip that load at startup (or when queries first enable).
      </p>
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

interface Props {
  active: boolean;
}

export default function DebugBypassPanel({ active }: Props) {
  const startup = useStartupBypassToggles();
  const scrollCache = useMemo(() => settingsScrollPersistence('debug'), []);

  return (
    <SettingsSectionShell
      ariaLabel="Debug settings"
      navLabel="Debug settings sections"
      sections={DEBUG_SETTINGS_SECTIONS}
      idPrefix="debug-settings"
      scrollCache={scrollCache}
      active={active}
      initialSection="overview"
      header={
        <header className="settings-section-page-header">
          <h2>Debug</h2>
          <p>Development-only toggles for startup bypass and orchestration tracing.</p>
        </header>
      }
    >
      <section id="debug-settings-overview" aria-labelledby="debug-settings-overview-title">
        <h3 id="debug-settings-overview-title" className="settings-section-title">
          Overview
        </h3>
        <div className="settings-card">
          <p className="settings-section-desc">
            Development-only toggles to isolate startup loads and reactive refresh paths. Checked =
            skip that path. Startup location/scan bypasses may require an app restart; orchestration
            toggles apply immediately. Watch the dev terminal for <code>[boot]</code> timing lines;{' '}
            <code>renderer:app-load-complete</code> marks when shell, settings, location counts, and
            library grid have all reported (or were bypassed).
          </p>
        </div>
      </section>

      <section id="debug-settings-startup" aria-labelledby="debug-settings-startup-title">
        <h3 id="debug-settings-startup-title" className="settings-section-title">
          Startup / bootstrap
        </h3>
        <BypassGroup
          rows={STARTUP_BYPASS_ROWS}
          snapshot={startup.snapshot}
          onToggle={(key, skip) => startup.set(key as keyof typeof startup.snapshot, skip)}
          onSetAll={startup.setAll}
        />
      </section>

      <section id="debug-settings-orchestration" aria-labelledby="debug-settings-orchestration-title">
        <h3 id="debug-settings-orchestration-title" className="settings-section-title">
          Event orchestration
        </h3>
        <OrchestrationDebugPanel embedded />
      </section>
    </SettingsSectionShell>
  );
}
