import { Suspense, useCallback, useMemo } from 'react';
import { api } from '../../api';
import AppErrorBoundary from '../../components/AppErrorBoundary';
import { SettingsView, type SettingsTab } from '@modules/settings';
import RouteScreenFallback from '../RouteScreenFallback';
import { contentNavigationRef } from '../navigationRef';

import { useAppBootstrap } from '@shell/AppBootstrapContext';
import { DEFAULT_SHELL_SETTINGS } from '@shell/shellSettings';
import type { ThemePreference } from '../../shared/types';
import { DEFAULT_AI_SETTINGS } from '../../shared/types';

interface Props {
  section: SettingsTab;
}

/** Settings route — reads bootstrap only; not tied to scan progress session updates. */
export function SettingsRouteContent({ section }: Props) {
  const { settings: settingsData, theme, updateSettings, setSettings } = useAppBootstrap();
  const settings = settingsData ?? DEFAULT_SHELL_SETTINGS;
  const aiSettingsSnapshot = JSON.stringify(settings.ai);
  const aiSettings = useMemo(
    () => ({ ...DEFAULT_AI_SETTINGS, ...settings.ai }),
    [aiSettingsSnapshot],
  );

  const onAiUpdated = useCallback(
    (ai: typeof aiSettings) => {
      updateSettings((s) => (s ? { ...s, ai } : s));
    },
    [updateSettings],
  );

  const onThemeChange = useCallback(
    (next: ThemePreference) => {
      void api.setTheme(next).then(setSettings);
    },
    [setSettings],
  );

  const onEmbedMetadataOnSaveChange = useCallback(
    (value: boolean) => {
      void api.updateGeneralSettings({ embedMetadataOnSave: value }).then(setSettings);
    },
    [setSettings],
  );

  const onScanOnLoadChange = useCallback(
    (value: boolean) => {
      void api.updateGeneralSettings({ scanOnLoad: value }).then(setSettings);
    },
    [setSettings],
  );

  const onPreserveAppleOriginalsOnExportChange = useCallback(
    (value: boolean) => {
      void api.updateGeneralSettings({ preserveAppleOriginalsOnExport: value }).then(setSettings);
    },
    [setSettings],
  );

  const onHideLivePhotoCompanionsChange = useCallback(
    (value: boolean) => {
      void api.updateGeneralSettings({ hideLivePhotoCompanions: value }).then(setSettings);
    },
    [setSettings],
  );

  const onHideNsfwChange = useCallback(
    (value: boolean) => {
      void api.updateGeneralSettings({ hideNsfw: value }).then(setSettings);
    },
    [setSettings],
  );

  const onGeoSettingsChange = useCallback(
    (patch: Parameters<typeof api.updateGeoSettings>[0]) => {
      void api.updateGeoSettings(patch).then((geo) => {
        updateSettings((s) => (s ? { ...s, geo } : s));
      });
    },
    [updateSettings],
  );

  const onRerunGpsBackfill = useCallback(() => {
    void api.rerunGpsBackfill();
  }, []);

  const onStartGeocode = useCallback(() => {
    void api.startGeocodeJob();
  }, []);

  const onSectionChange = useCallback((next: SettingsTab) => {
    if (contentNavigationRef.isReady()) {
      contentNavigationRef.navigate('Settings', { section: next });
    }
  }, []);

  return (
    <AppErrorBoundary label="Settings">
      <Suspense fallback={<RouteScreenFallback />}>
        <SettingsView
          settings={aiSettings}
          onAiUpdated={onAiUpdated}
          theme={theme}
          onThemeChange={onThemeChange}
          embedMetadataOnSave={settings.embedMetadataOnSave ?? false}
          onEmbedMetadataOnSaveChange={onEmbedMetadataOnSaveChange}
          scanOnLoad={settings.scanOnLoad ?? false}
          onScanOnLoadChange={onScanOnLoadChange}
          preserveAppleOriginalsOnExport={settings.preserveAppleOriginalsOnExport !== false}
          onPreserveAppleOriginalsOnExportChange={onPreserveAppleOriginalsOnExportChange}
          hideLivePhotoCompanions={settings.hideLivePhotoCompanions !== false}
          onHideLivePhotoCompanionsChange={onHideLivePhotoCompanionsChange}
          hideNsfw={settings.hideNsfw !== false}
          onHideNsfwChange={onHideNsfwChange}
          geo={settings.geo}
          onGeoSettingsChange={onGeoSettingsChange}
          onRerunGpsBackfill={onRerunGpsBackfill}
          onStartGeocode={onStartGeocode}
          section={section}
          onSectionChange={onSectionChange}
        />
      </Suspense>
    </AppErrorBoundary>
  );
}
