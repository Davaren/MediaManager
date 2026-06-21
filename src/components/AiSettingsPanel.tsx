import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import { toastError } from '../lib/globalFeedback';
import type {
  AiCapabilityStatus,
  AiProfileRecommendation,
  AiProgress,
  AiSettings,
  CloudFaceStatus,
  ModelInstallStatus,
} from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import { bypassStartupAiStatus } from '../shared/startupBypass';
import { AI_SETTINGS_SECTIONS, type AiSettingsSectionId } from '../shared/aiCapabilities';
import { pendingAiDraftPatch } from './ai/aiSettingsHelpers';
import AiSettingsSectionNav from './ai/AiSettingsSectionNav';
import AiSettingsOverview from './ai/AiSettingsOverview';
import AiSettingsAnalysisSection from './ai/AiSettingsAnalysisSection';
import AiSettingsCaptionsSection from './ai/AiSettingsCaptionsSection';
import AiSettingsAssistantSection from './ai/AiSettingsAssistantSection';
import AiSettingsFacesSection from './ai/AiSettingsFacesSection';
import AiSettingsPerformanceSection from './ai/AiSettingsPerformanceSection';
import { isMobile } from '../platform';

interface Props {
  settings: AiSettings;
  onUpdated: (ai: AiSettings) => void;
}

export default function AiSettingsPanel({ settings, onUpdated }: Props) {
  const { registerHandlers } = useOrchestrationPublish();
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [activeSection, setActiveSection] = useState<AiSettingsSectionId>('overview');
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
  const mainRef = useRef<HTMLDivElement>(null);
  const embeddedChatDownloadActiveRef = useRef(false);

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

  const scrollToSection = useCallback((id: AiSettingsSectionId) => {
    const container = mainRef.current;
    const el = document.getElementById(`ai-settings-${id}`);
    if (!container || !el) return;
    const top =
      el.getBoundingClientRect().top -
      container.getBoundingClientRect().top +
      container.scrollTop;
    container.scrollTo({ top: Math.max(0, top - 12), behavior: 'smooth' });
  }, []);

  useEffect(() => {
    const container = mainRef.current;
    if (!container) return;

    const sections = AI_SETTINGS_SECTIONS.map((s) =>
      document.getElementById(`ai-settings-${s.id}`),
    ).filter((el): el is HTMLElement => el != null);

    const observer = new IntersectionObserver(
      (entries) => {
        const visible = entries
          .filter((e) => e.isIntersecting)
          .sort((a, b) => b.intersectionRatio - a.intersectionRatio)[0];
        if (!visible?.target.id) return;
        const id = visible.target.id.replace('ai-settings-', '') as AiSettingsSectionId;
        setActiveSection(id);
      },
      { root: container, rootMargin: '-10% 0px -55% 0px', threshold: [0, 0.15, 0.4] },
    );

    for (const el of sections) observer.observe(el);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    if (!saving) setDraft(settings);
  }, [settings, saving]);

  const refreshStatus = useCallback(() => {
    void api.getHardwareProfile().then(setHardware);
    void api.getModelInstallStatus().then(setInstallStatus);
    if (!bypassStartupAiStatus() && typeof api.getAiCapabilityStatus === 'function') {
      void api.getAiCapabilityStatus().then(setCapabilityStatus);
    }
    if (draft.faceTier === 'cloud') {
      void api.getCloudFaceStatus().then(setCloudStatus);
    } else {
      setCloudStatus(null);
    }
  }, [draft.faceTier]);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus, draft.captioning, draft.aiModalityProviders, draft.aiCapabilities]);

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
      onUpdated({ ...DEFAULT_AI_SETTINGS, ...updated.ai });
      refreshStatus();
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
      refreshStatus();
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
      refreshStatus();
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
      refreshStatus();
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

  const scrollToCaptions = () => {
    setActiveSection('captions');
    scrollToSection('captions');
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
    <section className="ai-settings-shell" aria-label="AI settings">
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

      <div className="ai-settings-nav-chips-wrap">
        <AiSettingsSectionNav
          variant="chips"
          active={activeSection}
          onSelect={setActiveSection}
          onScrollTo={scrollToSection}
        />
      </div>

      <div className="ai-settings-layout">
        <aside className="ai-settings-nav-aside">
          <AiSettingsSectionNav
            variant="sidebar"
            active={activeSection}
            onSelect={setActiveSection}
            onScrollTo={scrollToSection}
          />
        </aside>

        <div className="ai-settings-main" ref={mainRef}>
          <AiSettingsOverview
            draft={draft}
            settings={settings}
            saving={saving}
            capabilityStatus={capabilityStatus}
            onNavigate={setActiveSection}
            onScrollTo={scrollToSection}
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
            onScrollToCaptions={scrollToCaptions}
          />

          <AiSettingsCaptionsSection
            draft={draft}
            settings={settings}
            saving={saving}
            save={save}
            setDraft={setDraft}
            capabilityStatus={capabilityStatus}
            refreshStatus={refreshStatus}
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

          <AiSettingsPerformanceSection
            draft={draft}
            saving={saving}
            save={save}
            hardware={hardware}
          />
        </div>
      </div>
    </section>
  );
}
