import { useEffect, useState } from 'react';
import { api } from '../api';
import type {
  AiProfileRecommendation,
  AiSettings,
  CaptionProvider,
  CaptionProviderStatus,
  CloudFaceStatus,
  FaceTier,
  ModelInstallStatus,
  RemoteLlmPreset,
} from '../shared/types';
import {
  DEFAULT_AI_SETTINGS,
  DEFAULT_CLUSTER_THRESHOLD,
  DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
  REMOTE_LLM_PRESETS,
} from '../shared/types';
import { likenessSettingsPatch, type LikenessValues } from '../shared/likenessPresets';
import LikenessPresetControl, { likenessStateFromSettings } from './LikenessPresetControl';
import SegmentedControl from './ui/SegmentedControl';

interface Props {
  settings: AiSettings;
  onUpdated: (ai: AiSettings) => void;
}

const FACE_TIER_OPTIONS: { value: FaceTier; label: string }[] = [
  { value: 'essential', label: 'Essential' },
  { value: 'enhanced', label: 'Enhanced' },
  { value: 'cloud', label: 'Cloud' },
];

const CAPTION_OPTIONS: { value: CaptionProvider; label: string }[] = [
  { value: 'none', label: 'Off' },
  { value: 'remote', label: 'Remote LLM' },
];

const REMOTE_PRESET_OPTIONS = REMOTE_LLM_PRESETS.map((p) => ({ value: p.id, label: p.label }));

export default function AiSettingsPanel({ settings, onUpdated }: Props) {
  const [draft, setDraft] = useState(settings);
  const [saving, setSaving] = useState(false);
  const [reembedding, setReembedding] = useState(false);
  const [reembedMessage, setReembedMessage] = useState<string | null>(null);
  const [hardware, setHardware] = useState<AiProfileRecommendation | null>(null);
  const [installStatus, setInstallStatus] = useState<ModelInstallStatus | null>(null);
  const [captionStatus, setCaptionStatus] = useState<CaptionProviderStatus | null>(null);
  const [cloudStatus, setCloudStatus] = useState<CloudFaceStatus | null>(null);
  const [downloadingEnhanced, setDownloadingEnhanced] = useState(false);

  useEffect(() => {
    setDraft(settings);
  }, [settings]);

  const refreshStatus = () => {
    void api.getHardwareProfile().then(setHardware);
    void api.getModelInstallStatus().then(setInstallStatus);
    void api.getCaptionProviderStatus().then(setCaptionStatus);
    if (draft.faceTier === 'cloud') {
      void api.getCloudFaceStatus().then(setCloudStatus);
    } else {
      setCloudStatus(null);
    }
  };

  useEffect(() => {
    refreshStatus();
  }, [
    draft.faceTier,
    draft.cloudFaceProvider,
    draft.captionProvider,
    draft.remoteLlmBaseUrl,
    draft.remoteLlmModel,
    draft.remoteLlmPreset,
    draft.awsRegion,
    draft.azureFaceEndpoint,
  ]);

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
    try {
      const updated = await api.updateAiSettings(partial);
      onUpdated({ ...DEFAULT_AI_SETTINGS, ...updated.ai });
      refreshStatus();
    } finally {
      setSaving(false);
    }
  };

  const applyRemoteLlmPreset = (preset: RemoteLlmPreset) => {
    const config = REMOTE_LLM_PRESETS.find((p) => p.id === preset);
    const patch: Partial<AiSettings> = { remoteLlmPreset: preset };
    if (config?.baseUrl) patch.remoteLlmBaseUrl = config.baseUrl;
    if (config?.defaultModel) patch.remoteLlmModel = config.defaultModel;
    void save(patch);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const downloadEnhanced = async () => {
    setDownloadingEnhanced(true);
    try {
      const result = await api.downloadEnhancedModels();
      if (result.ok) {
        await save({ faceTier: 'enhanced' });
      } else {
        window.alert(result.error ?? 'Download failed');
      }
      refreshStatus();
    } finally {
      setDownloadingEnhanced(false);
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

  return (
    <div className="ai-settings-panel">
      {hardware && (
        <p className="metadata-hint">
          Your system: {hardware.profile.totalRamGb} GB RAM, {hardware.profile.cpuCount} cores — suggested:{' '}
          {hardware.recommendedFaceTier} faces
          {hardware.recommendedCaptionProvider !== 'none'
            ? `, remote LLM captions${hardware.ollamaDetected ? ' (Ollama detected)' : ''}`
            : ''}
        </p>
      )}

      <h4 className="people-subsection-title">Face recognition</h4>

      <SegmentedControl
        value={draft.faceTier}
        options={FACE_TIER_OPTIONS}
        onChange={(v) => void save({ faceTier: v })}
        aria-label="Face tier"
      />

      {installStatus && (
        <p className="metadata-hint">
          Essential: {installStatus.essentialReady ? 'ready' : 'missing'} · Enhanced:{' '}
          {installStatus.enhancedReady ? 'ready' : 'not downloaded'} · CLIP:{' '}
          {installStatus.clipReady ? 'cached' : 'on first analyze'}
        </p>
      )}

      {draft.faceTier === 'enhanced' && !installStatus?.enhancedReady && (
        <button
          type="button"
          className="button-secondary"
          disabled={downloadingEnhanced || saving}
          onClick={() => void downloadEnhanced()}
        >
          {downloadingEnhanced ? 'Downloading Enhanced models…' : 'Download Enhanced models (~280 MB)'}
        </button>
      )}

      {draft.faceTier === 'cloud' && (
        <div className="ai-settings-cloud">
          <label className="metadata-field">
            <span>Cloud provider</span>
            <select
              value={draft.cloudFaceProvider}
              disabled={saving}
              onChange={(e) =>
                void save({ cloudFaceProvider: e.target.value as AiSettings['cloudFaceProvider'] })
              }
            >
              <option value="aws-rekognition">AWS Rekognition</option>
              <option value="azure-face">Azure Face</option>
            </select>
          </label>

          {draft.cloudFaceProvider === 'aws-rekognition' && (
            <>
              <label className="metadata-field">
                <span>AWS region</span>
                <input
                  type="text"
                  value={draft.awsRegion ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, awsRegion: e.target.value }))}
                  onBlur={() => {
                    if (draft.awsRegion !== settings.awsRegion) void save({ awsRegion: draft.awsRegion });
                  }}
                />
              </label>
              <label className="metadata-field">
                <span>Collection ID (auto-created if empty)</span>
                <input
                  type="text"
                  value={draft.awsRekognitionCollectionId ?? ''}
                  disabled={saving}
                  onChange={(e) =>
                    setDraft((d) => ({ ...d, awsRekognitionCollectionId: e.target.value }))
                  }
                  onBlur={() => {
                    if (draft.awsRekognitionCollectionId !== settings.awsRekognitionCollectionId) {
                      void save({ awsRekognitionCollectionId: draft.awsRekognitionCollectionId });
                    }
                  }}
                />
              </label>
              <label className="metadata-field">
                <span>Access key ID (optional if using AWS CLI profile)</span>
                <input
                  type="text"
                  value={draft.awsAccessKeyId ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, awsAccessKeyId: e.target.value }))}
                  onBlur={() => {
                    if (draft.awsAccessKeyId !== settings.awsAccessKeyId) {
                      void save({ awsAccessKeyId: draft.awsAccessKeyId });
                    }
                  }}
                />
              </label>
              <label className="metadata-field">
                <span>Secret access key</span>
                <input
                  type="password"
                  value={draft.awsSecretAccessKey ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, awsSecretAccessKey: e.target.value }))}
                  onBlur={() => {
                    if (draft.awsSecretAccessKey !== settings.awsSecretAccessKey) {
                      void save({ awsSecretAccessKey: draft.awsSecretAccessKey });
                    }
                  }}
                />
              </label>
            </>
          )}

          {draft.cloudFaceProvider === 'azure-face' && (
            <>
              <label className="metadata-field">
                <span>Azure Face endpoint</span>
                <input
                  type="text"
                  value={draft.azureFaceEndpoint ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, azureFaceEndpoint: e.target.value }))}
                  onBlur={() => {
                    if (draft.azureFaceEndpoint !== settings.azureFaceEndpoint) {
                      void save({ azureFaceEndpoint: draft.azureFaceEndpoint });
                    }
                  }}
                />
              </label>
              <label className="metadata-field">
                <span>API key</span>
                <input
                  type="password"
                  value={draft.azureFaceApiKey ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, azureFaceApiKey: e.target.value }))}
                  onBlur={() => {
                    if (draft.azureFaceApiKey !== settings.azureFaceApiKey) {
                      void save({ azureFaceApiKey: draft.azureFaceApiKey });
                    }
                  }}
                />
              </label>
              <label className="metadata-field">
                <span>Person group ID (auto-created if empty)</span>
                <input
                  type="text"
                  value={draft.azurePersonGroupId ?? ''}
                  disabled={saving}
                  onChange={(e) => setDraft((d) => ({ ...d, azurePersonGroupId: e.target.value }))}
                  onBlur={() => {
                    if (draft.azurePersonGroupId !== settings.azurePersonGroupId) {
                      void save({ azurePersonGroupId: draft.azurePersonGroupId });
                    }
                  }}
                />
              </label>
            </>
          )}

          {cloudStatus && (
            <p className={`ollama-status ollama-status--${cloudStatus.available ? 'ok' : 'off'}`}>
              {cloudStatus.available
                ? `Cloud connected${cloudStatus.collectionReady ? '' : ' — collection will be created on first use'}`
                : cloudStatus.error ?? 'Not connected'}
            </p>
          )}
        </div>
      )}

      <h4 className="people-subsection-title">Vision captions (optional)</h4>

      <SegmentedControl
        value={draft.captionProvider}
        options={CAPTION_OPTIONS}
        onChange={(v) => void save({ captionProvider: v })}
        aria-label="Caption provider"
      />

      {draft.captionProvider === 'remote' && (
        <>
          <SegmentedControl
            value={draft.remoteLlmPreset ?? 'openai'}
            options={REMOTE_PRESET_OPTIONS}
            onChange={(v) => applyRemoteLlmPreset(v)}
            aria-label="Remote LLM preset"
          />
          <label className="metadata-field">
            <span>API base URL</span>
            <input
              type="text"
              value={draft.remoteLlmBaseUrl}
              disabled={saving}
              onChange={(e) => setDraft((d) => ({ ...d, remoteLlmBaseUrl: e.target.value }))}
              onBlur={() => {
                if (draft.remoteLlmBaseUrl !== settings.remoteLlmBaseUrl) {
                  void save({ remoteLlmBaseUrl: draft.remoteLlmBaseUrl });
                }
              }}
            />
          </label>
          <label className="metadata-field">
            <span>Model</span>
            <input
              type="text"
              value={draft.remoteLlmModel}
              disabled={saving}
              onChange={(e) => setDraft((d) => ({ ...d, remoteLlmModel: e.target.value }))}
              onBlur={() => {
                if (draft.remoteLlmModel !== settings.remoteLlmModel) {
                  void save({ remoteLlmModel: draft.remoteLlmModel });
                }
              }}
            />
          </label>
          <label className="metadata-field">
            <span>API key (optional for local servers)</span>
            <input
              type="password"
              value={draft.remoteLlmApiKey ?? ''}
              disabled={saving}
              onChange={(e) => setDraft((d) => ({ ...d, remoteLlmApiKey: e.target.value }))}
              onBlur={() => {
                if (draft.remoteLlmApiKey !== settings.remoteLlmApiKey) {
                  void save({ remoteLlmApiKey: draft.remoteLlmApiKey });
                }
              }}
            />
          </label>
        </>
      )}

      {captionStatus && draft.captionProvider !== 'none' && (
        <p className={`ollama-status ollama-status--${captionStatus.available ? 'ok' : 'off'}`}>
          {captionStatus.available
            ? `Connected — ${captionStatus.model ?? captionStatus.provider}`
            : captionStatus.error ?? 'Not connected'}
        </p>
      )}

      <h4 className="people-subsection-title">Matching &amp; analysis</h4>

      <LikenessPresetControl
        preset={draft.likenessPreset ?? likenessStateFromSettings(draft).preset}
        values={{
          faceClusterThreshold: draft.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD,
          faceMatchMinScore: draft.faceMatchMinScore ?? DEFAULT_FACE_MATCH_MIN_SCORE,
          faceMatchMinMargin: draft.faceMatchMinMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN,
        }}
        disabled={saving}
        useSliders={false}
        onPresetChange={(preset, values) => {
          void save(likenessSettingsPatch(preset, values));
          setDraft((d) => ({ ...d, ...likenessSettingsPatch(preset, values) }));
        }}
        onValuesChange={(values: LikenessValues) => {
          const patch = likenessSettingsPatch('custom', values);
          setDraft((d) => ({ ...d, ...patch }));
        }}
        onValuesBlur={() => {
          if ((draft.likenessPreset ?? 'custom') !== 'custom') return;
          const saved = likenessStateFromSettings(settings);
          const current = likenessStateFromSettings(draft);
          if (
            current.values.faceClusterThreshold !== saved.values.faceClusterThreshold ||
            current.values.faceMatchMinScore !== saved.values.faceMatchMinScore ||
            current.values.faceMatchMinMargin !== saved.values.faceMatchMinMargin
          ) {
            void save(likenessSettingsPatch('custom', current.values));
          }
        }}
      />

      <label className="wizard-check">
        <input
          type="checkbox"
          checked={draft.autoAnalyzeOnScan}
          disabled={saving}
          onChange={(e) => void save({ autoAnalyzeOnScan: e.target.checked })}
        />
        Auto-analyze new photos after scan
      </label>

      <label className="wizard-check">
        <input
          type="checkbox"
          checked={draft.faceAutoAssignEnabled ?? false}
          disabled={saving}
          onChange={(e) => void save({ faceAutoAssignEnabled: e.target.checked })}
        />
        Auto-assign known people during analysis
      </label>

      {(draft.faceAutoAssignEnabled ?? false) && (
        <label className="metadata-field">
          <span>Auto-assign min score</span>
          <input
            type="number"
            min={0}
            max={1}
            step={0.01}
            value={draft.faceAutoAssignMinScore ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE}
            disabled={saving}
            onChange={(e) =>
              setDraft((d) => ({
                ...d,
                faceAutoAssignMinScore: parseFloat(e.target.value) || 0,
              }))
            }
            onBlur={() => {
              const v = draft.faceAutoAssignMinScore ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE;
              if (v !== (settings.faceAutoAssignMinScore ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE)) {
                void save({ faceAutoAssignMinScore: v });
              }
            }}
          />
        </label>
      )}

      <button
        type="button"
        className="button-secondary"
        disabled={reembedding || saving}
        onClick={() => void runReembed()}
      >
        {reembedding ? 'Re-embedding faces…' : 'Re-embed all faces'}
      </button>
      {reembedMessage && <p className="metadata-hint">{reembedMessage}</p>}

      <p className="metadata-hint">
        Switching face tier requires re-embed. Cloud providers send images to your configured vendor only.
      </p>
    </div>
  );
}
