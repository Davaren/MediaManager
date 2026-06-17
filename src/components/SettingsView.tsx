import type { ReactNode } from 'react';
import SegmentedControl from './ui/SegmentedControl';
import AiSettingsPanel from './AiSettingsPanel';
import CacheManagementPanel from './CacheManagementPanel';
import SettingsShell from './SettingsShell';
import type { AiSettings, ThemePreference } from '../shared/types';

export type SettingsTab = 'general' | 'ai';

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
];

interface Props {
  settings: AiSettings;
  onAiUpdated: (ai: AiSettings) => void;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  section: SettingsTab;
  leadingSlot?: ReactNode;
}

export default function SettingsView({
  settings,
  onAiUpdated,
  theme,
  onThemeChange,
  section,
  leadingSlot,
}: Props) {
  return (
    <SettingsShell leadingSlot={leadingSlot}>
      <div className="settings-view">
        {section === 'general' && (
          <section className="settings-section" aria-label="General">
            <div className="settings-card">
              <div className="settings-card-header">
                <h3>Appearance</h3>
                <p className="settings-section-desc">
                  Choose how Media Manager looks on this device.
                </p>
              </div>
              <SegmentedControl
                value={theme}
                options={THEME_OPTIONS}
                onChange={onThemeChange}
                aria-label="Theme"
              />
            </div>
            <div className="settings-card">
              <div className="settings-card-header">
                <h3>Cache</h3>
                <p className="settings-section-desc">
                  Media Manager stores generated thumbnails, conversions, and other derived data
                  separately from your original photos. Clearing caches is safe — files are rebuilt
                  when needed.
                </p>
              </div>
              <CacheManagementPanel embedded />
            </div>
          </section>
        )}
        {section === 'ai' && <AiSettingsPanel settings={settings} onUpdated={onAiUpdated} />}
      </div>
    </SettingsShell>
  );
}
