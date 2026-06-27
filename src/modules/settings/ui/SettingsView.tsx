import AiSettingsPanel from './AiSettingsPanel';
import DebugBypassPanel from './debug/DebugBypassPanel';
import GeneralSettingsPanel from './GeneralSettingsPanel';
import SettingsShell from './SettingsShell';
import type { AiSettings, GeoSettings, ThemePreference } from '../../../shared/types';

export type SettingsTab = 'general' | 'ai' | 'debug';

interface Props {
  settings: AiSettings;
  onAiUpdated: (ai: AiSettings) => void;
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
  section: SettingsTab;
  onSectionChange: (section: SettingsTab) => void;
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
  section,
  onSectionChange,
}: Props) {
  return (
    <SettingsShell activeSection={section} onSectionChange={onSectionChange}>
      <div className="settings-view" data-active-section={section}>
        <div
          className={`settings-page${section === 'general' ? ' settings-page--active' : ''}`}
          aria-hidden={section !== 'general'}
        >
          <div className="settings-page-scroll">
            <GeneralSettingsPanel
              active={section === 'general'}
              theme={theme}
              onThemeChange={onThemeChange}
              embedMetadataOnSave={embedMetadataOnSave}
              onEmbedMetadataOnSaveChange={onEmbedMetadataOnSaveChange}
              scanOnLoad={scanOnLoad}
              onScanOnLoadChange={onScanOnLoadChange}
              preserveAppleOriginalsOnExport={preserveAppleOriginalsOnExport}
              onPreserveAppleOriginalsOnExportChange={onPreserveAppleOriginalsOnExportChange}
              hideLivePhotoCompanions={hideLivePhotoCompanions}
              onHideLivePhotoCompanionsChange={onHideLivePhotoCompanionsChange}
              hideNsfw={hideNsfw}
              onHideNsfwChange={onHideNsfwChange}
              geo={geo}
              onGeoSettingsChange={onGeoSettingsChange}
              onRerunGpsBackfill={onRerunGpsBackfill}
              onStartGeocode={onStartGeocode}
            />
          </div>
        </div>

        <div
          className={`settings-page${section === 'ai' ? ' settings-page--active' : ''}`}
          aria-hidden={section !== 'ai'}
        >
          <div className="settings-page-scroll">
            <AiSettingsPanel settings={settings} onUpdated={onAiUpdated} active={section === 'ai'} />
          </div>
        </div>

        {import.meta.env.DEV && (
          <div
            className={`settings-page${section === 'debug' ? ' settings-page--active' : ''}`}
            aria-hidden={section !== 'debug'}
          >
            <div className="settings-page-scroll">
              <DebugBypassPanel active={section === 'debug'} />
            </div>
          </div>
        )}
      </div>
    </SettingsShell>
  );
}
