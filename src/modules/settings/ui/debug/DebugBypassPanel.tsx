import { useMemo } from 'react';
import { STARTUP_DATA_LOAD_ROWS } from '../../../../shared/bypassLabels';
import { enabledDataLoads } from '../../../../shared/startupBypass';
import { useStartupBypassToggles } from '../../../../hooks/useBypassToggles';
import OrchestrationDebugPanel from '../../../../components/OrchestrationDebugPanel';
import SettingsSectionShell from '../settings/SettingsSectionShell';
import { settingsScrollPersistence } from '../settingsScrollCache';
import ModuleLayoutOverview from './ModuleLayoutOverview';

export const DEBUG_SETTINGS_SECTIONS = [
  { id: 'overview', label: 'Overview' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'data-loading', label: 'Data loading' },
  { id: 'orchestration', label: 'Orchestration' },
] as const;

function DataLoadGroup({
  rows,
  snapshot,
  onSetEnabled,
  onSetAllEnabled,
  onEnableNext,
}: {
  rows: Array<{
    key: string;
    order: number;
    label: string;
    description: string;
    ownerLabel: string;
    requiresRestart?: boolean;
  }>;
  snapshot: Record<string, boolean>;
  onSetEnabled: (key: string, enabled: boolean) => void;
  onSetAllEnabled: (enabled: boolean) => void;
  onEnableNext: () => string | null;
}) {
  const enabledCount = rows.filter((row) => !snapshot[row.key]).length;
  const allEnabled = enabledCount === rows.length;
  const noneEnabled = enabledCount === 0;
  const nextKey = rows.find((row) => snapshot[row.key])?.key ?? null;

  return (
    <div className="settings-card">
      <p className="settings-section-desc">
        Checked = load enabled. Each row shows the owning <strong>module</strong> or layer. Use{' '}
        <strong>Enable next</strong> to turn loads on one at a time in the recommended order. Rows
        marked <span className="debug-data-load-restart">restart</span> only take effect after an
        app restart.
      </p>
      <p className="settings-section-desc debug-data-load-summary">
        {enabledCount} of {rows.length} loads enabled
        {enabledCount > 0 ? ` (${enabledDataLoads().join(', ')})` : ''}
      </p>
      <div className="settings-actions debug-data-load-actions">
        <button
          type="button"
          className="button-primary"
          disabled={allEnabled}
          onClick={() => onEnableNext()}
          title={nextKey ? `Enable ${nextKey}` : 'All loads are already enabled'}
        >
          Enable next{nextKey ? ` (${nextKey})` : ''}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={noneEnabled}
          onClick={() => onSetAllEnabled(false)}
        >
          Disable all
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={allEnabled}
          onClick={() => onSetAllEnabled(true)}
        >
          Enable all
        </button>
      </div>
      <div className="debug-bypass-list debug-data-load-list">
        {rows.map((row) => {
          const enabled = !snapshot[row.key];
          return (
            <label
              key={row.key}
              className={`check-row debug-bypass-row debug-data-load-row${enabled ? ' debug-data-load-row--enabled' : ''}`}
            >
              <input
                type="checkbox"
                checked={enabled}
                onChange={(e) => onSetEnabled(row.key, e.target.checked)}
              />
              <span>
                <span className="debug-data-load-title">
                  <span className="debug-data-load-order" aria-hidden="true">
                    {row.order}
                  </span>
                  <strong>{row.label}</strong>
                  <span className="debug-module-pill">{row.ownerLabel}</span>
                  {row.requiresRestart ? (
                    <span className="debug-data-load-restart">restart</span>
                  ) : null}
                </span>
                <span className="debug-bypass-key">{row.key}</span>
                <span className="settings-section-desc">{row.description}</span>
              </span>
            </label>
          );
        })}
      </div>
    </div>
  );
}

interface Props {
  active?: boolean;
}

export default function DebugBypassPanel({ active = true }: Props) {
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
      initialSection="data-loading"
      header={
        <header className="settings-section-page-header">
          <h2>Debug</h2>
          <p>
            Development-only tools for modular startup loads, orchestration tracing, and layout
            reference.
          </p>
        </header>
      }
    >
      <section id="debug-settings-overview" aria-labelledby="debug-settings-overview-title">
        <h3 id="debug-settings-overview-title" className="settings-section-title">
          Overview
        </h3>
        <div className="settings-card">
          <p className="settings-section-desc">
            Use <strong>Data loading</strong> to isolate slow startup phases by module. All loads
            start disabled in dev; enable them one at a time (or all at once) and watch the dev
            terminal for <code>[boot]</code> timing lines.{' '}
            <code>renderer:app-load-complete</code> marks when the <strong>shell</strong>,{' '}
            <strong>settings</strong> module, <strong>library</strong> location counts, and{' '}
            <strong>kernel</strong> library grid have all reported (or were bypassed).
          </p>
          <p className="settings-section-desc">
            <strong>Architecture</strong> lists layers and feature modules. <strong>Event
            orchestration</strong> maps bus subscribers to their owning module under{' '}
            <code>src/modules/&lt;name&gt;/orchestration/</code>.
          </p>
        </div>
      </section>

      <section id="debug-settings-architecture" aria-labelledby="debug-settings-architecture-title">
        <h3 id="debug-settings-architecture-title" className="settings-section-title">
          Architecture
        </h3>
        <ModuleLayoutOverview />
      </section>

      <section id="debug-settings-data-loading" aria-labelledby="debug-settings-data-loading-title">
        <h3 id="debug-settings-data-loading-title" className="settings-section-title">
          Data loading
        </h3>
        <DataLoadGroup
          rows={STARTUP_DATA_LOAD_ROWS}
          snapshot={startup.snapshot}
          onSetEnabled={(key, enabled) => startup.setEnabled(key as keyof typeof startup.snapshot, enabled)}
          onSetAllEnabled={startup.setAllEnabled}
          onEnableNext={startup.enableNext}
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
