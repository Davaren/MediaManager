import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { useOrchestrationPublish } from '../../../orchestration/OrchestrationProvider';
import { toastError } from '../../../lib/globalFeedback';
import type {
  AiCapabilityStatus,
  AiProfileRecommendation,
  AiProgress,
  AiSettings,
  CloudFaceStatus,
  ModelInstallStatus,
} from '../../../shared/types';
import { DEFAULT_AI_SETTINGS } from '../../../shared/types';
import { bypassStartupAiStatus } from '../../../shared/startupBypass';
import { AI_SETTINGS_SECTIONS } from '../../../shared/aiCapabilities';
import {
  aiSettingsContentEqual,
  aiSettingsStatusRefreshKey,
  pendingAiDraftPatch,
} from './ai/aiSettingsHelpers';
import {
  readAiSettingsStatusCache,
  writeAiSettingsStatusCache,
} from './ai/aiSettingsStatusCache';
import { aiSettingsScrollPersistence } from './ai/aiSettingsScrollCache';
import SettingsSectionShell from './settings/SettingsSectionShell';
import AiSettingsOverview from './ai/AiSettingsOverview';
import AiSettingsAnalysisSection from './ai/AiSettingsAnalysisSection';
import AiSettingsCaptionsSection from './ai/AiSettingsCaptionsSection';
import AiSettingsAssistantSection from './ai/AiSettingsAssistantSection';
import AiSettingsFacesSection from './ai/AiSettingsFacesSection';
import AiSettingsPerformanceSection from './ai/AiSettingsPerformanceSection';
import { isMobile } from '../../../platform';

interface Props {
  settings: AiSettings;
  onUpdated: (ai: AiSettings) => void;
  active: boolean;
}

function AiSettingsPanel({ settings, onUpdated, active }: Props) {
  const { registerHandlers } = useOrchestrationPublish();
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [reembedding, setReembedding] = useState(false);
  const [reembedMessage, setReembedMessage] = useState<string | null>(null);
  const [hardware, setHardware] = useState<AiProfileRecommendation | null>(null);
  const [installStatus, setInstallStatus] = useState<ModelInstallStatus | null>(null);
  const [capabilityStatus, setCapabilityStatus] = useState<AiCapabilityStatus | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudFaceStatus | null>(null);
  const [downloadingEnhanced, setDownloadingEnhanced] = useState(false);
  const [downloadingNsfw, setDownloadingNsfw] = useState(false);
  const [downloadingEmbeddedChat, setDownloadingEmbeddedChat] = useState(false);
  const [embeddedChatProgress, setEmbeddedChatProgress] = useState<AiProgress | null>(null);
  const externalSettingsRef = useRef(settings);
  const embeddedChatDownloadActiveRef = useRef(false);
  const lastFetchedStatusKeyRef = useRef<string | null>(null);
  const scrollCache = useMemo(() => aiSettingsScrollPersistence, []);

  useEffect(() => {
    return registerHandlers({
      handleAiDownloadProgress: (p) => {
        if (!embeddedChatDownloadActiveRef.current) return;
        if (p.phase === 'loading-models') {
          setEmbeddedChatProgress(p);
        }
      },
    });
  }, [registerHandlers]);

  useEffect(() => {
    void api.getHardwareProfile().then(setHardware);
  }, []);

  useEffect(() => {
    if (saving) return;
    if (aiSettingsContentEqual(externalSettingsRef.current, settings)) return;
    externalSettingsRef.current = settings;
    setDraft(settings);
  }, [settings, saving]);

  const refreshCapabilityStatus = useCallback(() => {
    const key = aiSettingsStatusRefreshKey(draft);
    void (async () => {
      const install = await api.getModelInstallStatus();
      let capability: AiCapabilityStatus | null = null;
      if (!bypassStartupAiStatus() && typeof api.getAiCapabilityStatus === 'function') {
        capability = await api.getAiCapabilityStatus();
      }
      writeAiSettingsStatusCache(key, install, capability);
      setInstallStatus((prev) =>
        prev && JSON.stringify(prev) === JSON.stringify(install) ? prev : install,
      );
      setCapabilityStatus((prev) =>
        prev && capability && JSON.stringify(prev) === JSON.stringify(capability)
          ? prev
          : capability,
      );
    })();
    if (draft.faceTier === 'cloud') {
      void api.getCloudFaceStatus().then((next) => {
        setCloudStatus((prev) =>
          prev && JSON.stringify(prev) === JSON.stringify(next) ? prev : next,
        );
      });
    } else {
      setCloudStatus((prev) => (prev === null ? prev : null));
    }
  }, [draft]);

  const statusRefreshKey = aiSettingsStatusRefreshKey(draft);

  useEffect(() => {
    const cached = readAiSettingsStatusCache(statusRefreshKey);
    if (cached) {
      setInstallStatus(cached.installStatus);
      setCapabilityStatus(cached.capabilityStatus);
      lastFetchedStatusKeyRef.current = statusRefreshKey;
      return;
    }
    if (lastFetchedStatusKeyRef.current === statusRefreshKey) return;
    lastFetchedStatusKeyRef.current = statusRefreshKey;
    refreshCapabilityStatus();
  }, [refreshCapabilityStatus, statusRefreshKey]);

  const save = async (partial: Partial<AiSettings>) => {
    const next = { ...draft, ...partial };
    if (partial.faceTier !== undefined) {
      next.faceTierUserOverride = true;
    }
    if (partial.captionProvider !== undefined) {
      next.captionProviderUserOverride = true;
    }
    setDraft(next);
    setSaving(true);
    setSaveError(null);
    try {
      const payload = { ...pendingAiDraftPatch(settings, next), ...partial };
      const updated = await api.updateAiSettings(payload);
      const merged = { ...DEFAULT_AI_SETTINGS, ...updated.ai };
      externalSettingsRef.current = merged;
      onUpdated(merged);
      refreshCapabilityStatus();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
      setDraft(settings);
    } finally {
      setSaving(false);
    }
  };

  const downloadEnhanced = async () => {
    setDownloadingEnhanced(true);
    try {
      const result = await api.downloadEnhancedModels();
      if (result.ok) {
        await save({ faceTier: 'enhanced' });
      } else {
        toastError(result.error ?? 'Download failed');
      }
      refreshCapabilityStatus();
    } finally {
      setDownloadingEnhanced(false);
    }
  };

  const downloadEmbeddedChat = async () => {
    setDownloadingEmbeddedChat(true);
    embeddedChatDownloadActiveRef.current = true;
    setEmbeddedChatProgress({ phase: 'loading-models', done: 0, total: 1, label: 'Starting download…' });
    const poll = window.setInterval(() => {
      void api.getModelInstallStatus().then(setInstallStatus);
    }, 750);
    try {
      const result = await api.downloadEmbeddedChatModel(isMobile());
      if (!result.ok) {
        toastError(result.error ?? 'Download failed');
      }
      refreshCapabilityStatus();
    } finally {
      window.clearInterval(poll);
      embeddedChatDownloadActiveRef.current = false;
      setDownloadingEmbeddedChat(false);
      setEmbeddedChatProgress(null);
    }
  };

  const downloadNsfw = async () => {
    setDownloadingNsfw(true);
    try {
      const result = await api.downloadNsfwModel();
      if (!result.ok) {
        toastError(result.error ?? 'Download failed');
      }
      refreshCapabilityStatus();
    } finally {
      setDownloadingNsfw(false);
    }
  };

  const runReembed = async () => {
    setReembedding(true);
    setReembedMessage(null);
    try {
      const result = await api.reembedFaces();
      setReembedMessage(
        `Re-embedded ${result.analyzed} photo${result.analyzed === 1 ? '' : 's'}` +
          (result.failed > 0 ? ` (${result.failed} failed)` : ''),
      );
    } catch (err) {
      setReembedMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setReembedding(false);
    }
  };

  const saveSharedKey = (value: string) => {
    setDraft((d) => ({ ...d, remoteLlmApiKey: value }));
  };

  const commitSharedKey = () => {
    if (!draft.remoteLlmApiKey && settings.hasRemoteLlmApiKey) return;
    if (draft.remoteLlmApiKey !== settings.remoteLlmApiKey) {
      void save({ remoteLlmApiKey: draft.remoteLlmApiKey });
    }
  };

  return (
    <SettingsSectionShell
      ariaLabel="AI settings"
      navLabel="AI settings sections"
      sections={AI_SETTINGS_SECTIONS}
      idPrefix="ai-settings"
      scrollCache={scrollCache}
      active={active}
      initialSection="overview"
      header={
        <>
          <header className="settings-section-page-header">
            <h2>AI</h2>
            <p>Analysis, face recognition, captions, and the library assistant.</p>
          </header>

          {saveError && (
            <p className="metadata-error" role="alert">
              {saveError}
            </p>
          )}

          {hardware && (
            <div className="settings-system-banner">
              <strong>Your system:</strong> {hardware.profile.totalRamGb} GB RAM (
              {hardware.profile.freeRamGb} GB free), {hardware.profile.cpuCount} cores — suggested:{' '}
              {hardware.recommendedFaceTier} faces
              {hardware.recommendedCaptionProvider !== 'none'
                ? `, remote LLM captions${hardware.ollamaDetected ? ' (Ollama detected)' : ''}`
                : ''}
              {' · '}
              max analyze parallelism: {hardware.performanceLimits.recommendedMaxAnalyzeParallelism}
            </div>
          )}
        </>
      }
    >
      <AiSettingsOverview
        draft={draft}
        settings={settings}
        saving={saving}
        capabilityStatus={capabilityStatus}
        onSharedKeyChange={saveSharedKey}
        onSharedKeyBlur={commitSharedKey}
      />

      <AiSettingsAnalysisSection
        draft={draft}
        settings={settings}
        saving={saving}
        save={save}
        setDraft={setDraft}
        installStatus={installStatus}
        capabilityStatus={capabilityStatus}
        cloudStatus={cloudStatus}
        downloadingEnhanced={downloadingEnhanced}
        downloadingNsfw={downloadingNsfw}
        onDownloadEnhanced={() => void downloadEnhanced()}
        onDownloadNsfw={() => void downloadNsfw()}
      />

      <AiSettingsFacesSection
        draft={draft}
        settings={settings}
        saving={saving}
        save={save}
        setDraft={setDraft}
        reembedding={reembedding}
        reembedMessage={reembedMessage}
        onReembed={() => void runReembed()}
      />

      <AiSettingsCaptionsSection
        draft={draft}
        settings={settings}
        saving={saving}
        save={save}
        setDraft={setDraft}
        capabilityStatus={capabilityStatus}
        refreshStatus={refreshCapabilityStatus}
      />

      <AiSettingsAssistantSection
        draft={draft}
        settings={settings}
        saving={saving}
        save={save}
        setDraft={setDraft}
        capabilityStatus={capabilityStatus}
        installStatus={installStatus}
        downloadingEmbeddedChat={downloadingEmbeddedChat}
        embeddedChatProgress={embeddedChatProgress}
        onDownloadEmbeddedChat={() => void downloadEmbeddedChat()}
      />

      <AiSettingsPerformanceSection
        draft={draft}
        saving={saving}
        save={save}
        hardware={hardware}
      />
    </SettingsSectionShell>
  );
}

export default memo(AiSettingsPanel, (prev, next) =>
  aiSettingsContentEqual(prev.settings, next.settings) &&
    prev.onUpdated === next.onUpdated &&
    prev.active === next.active,
);
