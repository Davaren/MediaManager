import { useMemo } from 'react';
import SegmentedControl from '../../../components/ui/SegmentedControl';
import CacheManagementPanel from '../../../components/CacheManagementPanel';
import SettingsSectionShell from './settings/SettingsSectionShell';
import { settingsScrollPersistence } from './settingsScrollCache';
import type { GeoSettings, ThemePreference } from '../../../shared/types';

export const GENERAL_SETTINGS_SECTIONS = [
  { id: 'appearance', label: 'Appearance' },
  { id: 'library', label: 'Library & files' },
  { id: 'places', label: 'Places & GPS' },
  { id: 'storage', label: 'Storage & cache' },
] as const;

const THEME_OPTIONS: { value: ThemePreference; label: string }[] = [
  { value: 'light', label: 'Light' },
  { value: 'system', label: 'System' },
  { value: 'dark', label: 'Dark' },
];

interface Props {
  active: boolean;
  theme: ThemePreference;
  onThemeChange: (theme: ThemePreference) => void;
  embedMetadataOnSave: boolean;
  onEmbedMetadataOnSaveChange: (value: boolean) => void;
  scanOnLoad: boolean;
  onScanOnLoadChange: (value: boolean) => void;
  preserveAppleOriginalsOnExport: boolean;
  onPreserveAppleOriginalsOnExportChange: (value: boolean) => void;
  hideLivePhotoCompanions: boolean;
  onHideLivePhotoCompanionsChange: (value: boolean) => void;
  hideNsfw: boolean;
  onHideNsfwChange: (value: boolean) => void;
  geo?: GeoSettings;
  onGeoSettingsChange?: (patch: Partial<GeoSettings>) => void;
  onRerunGpsBackfill?: () => void;
  onStartGeocode?: () => void;
}

export default function GeneralSettingsPanel({
  active,
  theme,
  onThemeChange,
  embedMetadataOnSave,
  onEmbedMetadataOnSaveChange,
  scanOnLoad,
  onScanOnLoadChange,
  preserveAppleOriginalsOnExport,
  onPreserveAppleOriginalsOnExportChange,
  hideLivePhotoCompanions,
  onHideLivePhotoCompanionsChange,
  hideNsfw,
  onHideNsfwChange,
  geo,
  onGeoSettingsChange,
  onRerunGpsBackfill,
  onStartGeocode,
}: Props) {
  const scrollCache = useMemo(() => settingsScrollPersistence('general'), []);

  return (
    <SettingsSectionShell
      ariaLabel="General settings"
      navLabel="General settings sections"
      sections={GENERAL_SETTINGS_SECTIONS}
      idPrefix="general-settings"
      scrollCache={scrollCache}
      active={active}
      initialSection="appearance"
      header={
        <header className="settings-section-page-header">
          <h2>General</h2>
          <p>
            Theme, library behavior, places, and local storage.
            {import.meta.env.DEV ? (
              <>
                {' '}
                Open the <strong>Debug</strong> tab for modular architecture reference and startup
                toggles.
              </>
            ) : null}
          </p>
        </header>
      }
    >
      <section id="general-settings-appearance" aria-labelledby="general-settings-appearance-title">
        <h3 id="general-settings-appearance-title" className="settings-section-title">
          Appearance
        </h3>
        <div className="settings-card">
          <p className="settings-section-desc">
            Choose how Media Manager looks on this device.
          </p>
          <SegmentedControl
            value={theme}
            options={THEME_OPTIONS}
            onChange={onThemeChange}
            aria-label="Theme"
          />
        </div>
      </section>

      <section id="general-settings-library" aria-labelledby="general-settings-library-title">
        <h3 id="general-settings-library-title" className="settings-section-title">
          Library &amp; files
        </h3>
        <div className="settings-card">
          <div className="settings-subsection">
            <h4 className="settings-subsection-title">Metadata</h4>
            <p className="settings-section-desc">
              Choose whether caption, tags, and other metadata are written into original files when
              you save edits in the app.
            </p>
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
              Image files may be re-encoded. You can also use Write to file on individual photos or
              the Embed metadata tool for bulk updates.
            </p>
          </div>

          <div className="settings-subsection">
            <h4 className="settings-subsection-title">Library</h4>
            <p className="settings-section-desc">
              Control whether managed locations are scanned automatically when Media Manager starts.
            </p>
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
            <label className="check-row">
              <input
                type="checkbox"
                checked={hideLivePhotoCompanions}
                onChange={(e) => onHideLivePhotoCompanionsChange(e.target.checked)}
              />
              <span>Hide Live Photo companion videos in the library grid</span>
            </label>
            <p className="settings-section-desc">
              Apple Live Photos are stored as a still plus a companion MOV. When hidden, only the still
              appears in the grid; motion still plays when you open the photo.
            </p>
            <label className="check-row">
              <input
                type="checkbox"
                checked={hideNsfw}
                onChange={(e) => onHideNsfwChange(e.target.checked)}
              />
              <span>Hide NSFW photos in the library</span>
            </label>
            <p className="settings-section-desc">
              When enabled, NSFW-flagged photos are hidden from library queries on the server. Use
              &ldquo;NSFW only&rdquo; search to find them.
            </p>
          </div>

          <div className="settings-subsection">
            <h4 className="settings-subsection-title">Export</h4>
            <p className="settings-section-desc">
              Control whether exports keep Apple-compatible originals for Live Photos.
            </p>
            <label className="check-row">
              <input
                type="checkbox"
                checked={preserveAppleOriginalsOnExport}
                onChange={(e) => onPreserveAppleOriginalsOnExportChange(e.target.checked)}
              />
              <span>Preserve Apple originals on export (HEIC/JPG + MOV + .AAE)</span>
            </label>
          </div>
        </div>
      </section>

      <section id="general-settings-places" aria-labelledby="general-settings-places-title">
        <h3 id="general-settings-places-title" className="settings-section-title">
          Places &amp; GPS
        </h3>
        <div className="settings-card">
          <p className="settings-section-desc">
            Read GPS from photo EXIF at scan time. Optional reverse geocoding sends coordinates to
            OpenStreetMap Nominatim to resolve city and country names (opt-in).
          </p>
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
      </section>

      <section id="general-settings-storage" aria-labelledby="general-settings-storage-title">
        <h3 id="general-settings-storage-title" className="settings-section-title">
          Storage &amp; cache
        </h3>
        <div className="settings-card">
          <p className="settings-section-desc">
            Media Manager stores generated thumbnails, conversions, and other derived data separately
            from your original photos. Clearing caches is safe — files are rebuilt when needed.
          </p>
          <CacheManagementPanel embedded />
        </div>
      </section>
    </SettingsSectionShell>
  );
}
