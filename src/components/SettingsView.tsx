import type { ReactNode } from 'react';
import SegmentedControl from './ui/SegmentedControl';
import AiSettingsPanel from './AiSettingsPanel';
import CacheManagementPanel from './CacheManagementPanel';
import DebugBypassPanel from './DebugBypassPanel';
import SettingsShell from './SettingsShell';
import type { AiSettings, GeoSettings, ThemePreference } from '../shared/types';

export type SettingsTab = 'general' | 'ai' | 'debug';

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
  embedMetadataOnSave: boolean;
  onEmbedMetadataOnSaveChange: (value: boolean) => void;
  scanOnLoad: boolean;
  onScanOnLoadChange: (value: boolean) => void;
  geo?: GeoSettings;
  onGeoSettingsChange?: (patch: Partial<GeoSettings>) => void;
  onRerunGpsBackfill?: () => void;
  onStartGeocode?: () => void;
  section: SettingsTab;
  leadingSlot?: ReactNode;
}

export default function SettingsView({
  settings,
  onAiUpdated,
  theme,
  onThemeChange,
  embedMetadataOnSave,
  onEmbedMetadataOnSaveChange,
  scanOnLoad,
  onScanOnLoadChange,
  geo,
  onGeoSettingsChange,
  onRerunGpsBackfill,
  onStartGeocode,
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
                <h3>Metadata</h3>
                <p className="settings-section-desc">
                  Choose whether caption, tags, and other metadata are written into original files
                  when you save edits in the app.
                </p>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={embedMetadataOnSave}
                  onChange={(e) => onEmbedMetadataOnSaveChange(e.target.checked)}
                />
                <span>Write metadata to file when saving</span>
              </label>
              <p className="settings-section-desc">
                When enabled, metadata changes are embedded into the original file after each save.
                Image files may be re-encoded. You can also use Write to file on individual photos
                or the Embed metadata tool for bulk updates.
              </p>
            </div>
            <div className="settings-card">
              <div className="settings-card-header">
                <h3>Library</h3>
                <p className="settings-section-desc">
                  Control whether managed locations are scanned automatically when Media Manager
                  starts.
                </p>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={scanOnLoad}
                  onChange={(e) => onScanOnLoadChange(e.target.checked)}
                />
                <span>Scan empty locations on load</span>
              </label>
              <p className="settings-section-desc">
                When enabled, locations with no indexed photos are scanned at startup. When disabled,
                scan manually from a location&apos;s menu.
              </p>
            </div>
            <div className="settings-card">
              <div className="settings-card-header">
                <h3>Places &amp; GPS</h3>
                <p className="settings-section-desc">
                  Read GPS from photo EXIF at scan time. Optional reverse geocoding sends coordinates
                  to OpenStreetMap Nominatim to resolve city and country names (opt-in).
                </p>
              </div>
              <label className="check-row">
                <input
                  type="checkbox"
                  checked={geo?.geoGeocodingEnabled === true}
                  onChange={(e) => onGeoSettingsChange?.({ geoGeocodingEnabled: e.target.checked })}
                />
                <span>Enable reverse geocoding (sends coordinates to Nominatim)</span>
              </label>
              <div className="settings-actions">
                <button type="button" className="button-secondary" onClick={() => onRerunGpsBackfill?.()}>
                  Re-read GPS from files
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={!geo?.geoGeocodingEnabled}
                  onClick={() => onStartGeocode?.()}
                >
                  Geocode now
                </button>
              </div>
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
        {section === 'debug' && import.meta.env.DEV && <DebugBypassPanel />}
      </div>
    </SettingsShell>
  );
}
