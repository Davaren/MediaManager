import type { AiCapabilityStatus, AiSettings, ModelInstallStatus } from '../../../../shared/types';
import { resolveAnalysisSteps } from '../../../../shared/analysisSteps';
import type { AnalysisSteps } from '../../../../shared/types';
import SegmentedControl from '../../../../components/ui/SegmentedControl';
import { useSettingsSectionActions } from '../settings/SettingsSectionContext';
import { patchCapability, statusPill } from './aiSettingsHelpers';

const FACE_TIER_OPTIONS: {
  value: AiSettings['faceTier'];
  label: string;
  hint: string;
}[] = [
  {
    value: 'essential',
    label: 'Essential',
    hint: 'Face-api.js — fast, runs fully offline. Good default for most libraries.',
  },
  {
    value: 'enhanced',
    label: 'Enhanced',
    hint: 'AuraFace — preferred for accuracy; ~280 MB download required.',
  },
  {
    value: 'cloud',
    label: 'Cloud',
    hint: 'AWS Rekognition or Azure Face — best accuracy, sends images to your vendor.',
  },
];

interface Props {
  draft: AiSettings;
  settings: AiSettings;
  saving: boolean;
  save: (partial: Partial<AiSettings>) => Promise<void>;
  setDraft: React.Dispatch<React.SetStateAction<AiSettings>>;
  installStatus: ModelInstallStatus | null;
  capabilityStatus: AiCapabilityStatus | null;
  cloudStatus: { available: boolean; error?: string; collectionReady?: boolean } | null;
  downloadingEnhanced: boolean;
  downloadingNsfw: boolean;
  onDownloadEnhanced: () => void;
  onDownloadNsfw: () => void;
  onScrollToCaptions?: () => void;
}

export default function AiSettingsAnalysisSection({
  draft,
  settings,
  saving,
  save,
  setDraft,
  installStatus,
  capabilityStatus,
  cloudStatus,
  downloadingEnhanced,
  downloadingNsfw,
  onDownloadEnhanced,
  onDownloadNsfw,
  onScrollToCaptions,
}: Props) {
  const sectionActions = useSettingsSectionActions();
  const scrollToCaptions = () => {
    if (sectionActions) {
      sectionActions.setActiveSection('captions');
      sectionActions.scrollToSection('captions');
      return;
    }
    onScrollToCaptions?.();
  };

  const analysisSteps = resolveAnalysisSteps(draft);
  const activeFaceTierHint = FACE_TIER_OPTIONS.find((o) => o.value === draft.faceTier)?.hint;

  const saveAnalysisStep = (key: keyof AnalysisSteps, value: boolean) => {
    const next = { ...draft.analysisSteps, [key]: value };
    const aiCapabilities = {
      ...draft.aiCapabilities,
      ...(key === 'faceDetection' ? { faceDetection: value } : {}),
      ...(key === 'faceEmbeddings' ? { faceEmbeddings: value } : {}),
      ...(key === 'sceneTags' ? { sceneClassification: value } : {}),
      ...(key === 'captions' ? { visionCaptions: value } : {}),
    };
    void save({ analysisSteps: next, aiCapabilities });
    setDraft((d) => ({ ...d, analysisSteps: next, aiCapabilities }));
  };

  const nsfwPill = statusPill(capabilityStatus?.nsfwClassification);

  return (
    <section id="ai-settings-analysis" aria-labelledby="ai-settings-analysis-title">
      <h3 id="ai-settings-analysis-title" className="settings-section-title">
        Library analysis
      </h3>

      <div className="ai-capability-card">
        <div className="ai-capability-card-header">
          <div>
            <h4 className="ai-capability-card-title">Face recognition</h4>
            <p className="ai-capability-card-desc">
              Choose how faces are detected and matched during analyze.
            </p>
          </div>
        </div>
        <div className="ai-capability-card-body">
          <SegmentedControl
            value={draft.faceTier}
            options={FACE_TIER_OPTIONS}
            onChange={(v) => void save({ faceTier: v })}
            aria-label="Face tier"
          />
          {activeFaceTierHint && <p className="settings-section-desc">{activeFaceTierHint}</p>}
          {installStatus && (
            <p className="settings-section-desc">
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
              onClick={onDownloadEnhanced}
            >
              {downloadingEnhanced ? 'Downloading Enhanced models…' : 'Download Enhanced models (~280 MB)'}
            </button>
          )}
          {draft.faceTier === 'cloud' && (
            <details className="settings-prompt-preview">
              <summary>Cloud credentials</summary>
              <div className="ai-settings-cloud">
                <label className="metadata-field">
                  <span>Cloud provider</span>
                  <select
                    value={draft.cloudFaceProvider}
                    disabled={saving}
                    onChange={(e) =>
                      void save({
                        cloudFaceProvider: e.target.value as AiSettings['cloudFaceProvider'],
                      })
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
                          if (draft.awsRegion !== settings.awsRegion) {
                            void save({ awsRegion: draft.awsRegion });
                          }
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
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, awsSecretAccessKey: e.target.value }))
                        }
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
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, azureFaceEndpoint: e.target.value }))
                        }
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
                        onChange={(e) =>
                          setDraft((d) => ({ ...d, azurePersonGroupId: e.target.value }))
                        }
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
                  <p
                    className={`settings-status settings-status--${cloudStatus.available ? 'ok' : 'off'}`}
                  >
                    {cloudStatus.available
                      ? `Cloud connected${cloudStatus.collectionReady ? '' : ' — collection will be created on first use'}`
                      : cloudStatus.error ?? 'Not connected'}
                  </p>
                )}
              </div>
            </details>
          )}
        </div>
      </div>

      <div className="ai-capability-card" style={{ marginTop: 'var(--space-4)' }}>
        <div className="ai-capability-card-header">
          <div>
            <h4 className="ai-capability-card-title">NSFW detection</h4>
            <p className="ai-capability-card-desc">
              Flags nudity and graphic gore during analysis for library filtering.
            </p>
          </div>
          <span className={`ai-status-pill ai-status-pill--${nsfwPill.variant}`}>{nsfwPill.label}</span>
        </div>
        <div className="ai-capability-card-body">
          <label className="metadata-field ai-settings-checkbox">
            <input
              type="checkbox"
              checked={draft.nsfwCheckEnabled !== false}
              disabled={saving}
              onChange={(e) => {
                const enabled = e.target.checked;
                void save({
                  nsfwCheckEnabled: enabled,
                  aiCapabilities: {
                    ...draft.aiCapabilities,
                    nsfwClassification: enabled,
                  },
                });
              }}
            />
            <span>Detect NSFW content during analysis</span>
          </label>
          <label className="metadata-field">
            <span>NSFW threshold</span>
            <input
              type="range"
              min={0.5}
              max={0.95}
              step={0.05}
              value={draft.nsfwThreshold ?? 0.7}
              disabled={saving || draft.nsfwCheckEnabled === false}
              onChange={(e) =>
                setDraft((d) => ({ ...d, nsfwThreshold: Number(e.target.value) }))
              }
              onMouseUp={() => {
                const value = draft.nsfwThreshold ?? 0.7;
                if (value !== (settings.nsfwThreshold ?? 0.7)) {
                  void save({ nsfwThreshold: value });
                }
              }}
            />
            <span className="metadata-hint">{(draft.nsfwThreshold ?? 0.7).toFixed(2)}</span>
          </label>
          {installStatus && (
            <p className="settings-section-desc">
              NSFW model: {installStatus.nsfwModelReady ? 'ready' : 'not downloaded'}
              {!installStatus.nsfwModelReady && ' — falls back to captioning provider or CLIP'}
            </p>
          )}
          {draft.nsfwCheckEnabled !== false && !installStatus?.nsfwModelReady && (
            <button
              type="button"
              className="button-secondary"
              disabled={downloadingNsfw || saving}
              onClick={onDownloadNsfw}
            >
              {downloadingNsfw ? 'Downloading NSFW model…' : 'Download NSFW model (~90 MB)'}
            </button>
          )}
        </div>
      </div>

      <div className="ai-capability-card" style={{ marginTop: 'var(--space-4)' }}>
        <div className="ai-capability-card-header">
          <div>
            <h4 className="ai-capability-card-title">Default analysis steps</h4>
            <p className="ai-capability-card-desc">
              Overridable each run in the Analyze wizard.
            </p>
          </div>
        </div>
        <div className="ai-capability-card-body">
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={analysisSteps.faceDetection}
              disabled={saving}
              onChange={(e) => saveAnalysisStep('faceDetection', e.target.checked)}
            />
            Face detection
          </label>
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={analysisSteps.faceEmbeddings}
              disabled={saving || draft.faceTier === 'cloud'}
              onChange={(e) => saveAnalysisStep('faceEmbeddings', e.target.checked)}
            />
            Face embeddings
          </label>
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={analysisSteps.sceneTags}
              disabled={saving}
              onChange={(e) => saveAnalysisStep('sceneTags', e.target.checked)}
            />
            Scene tags (CLIP)
          </label>
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={analysisSteps.captions}
              disabled={saving || draft.captionProvider === 'none'}
              onChange={(e) => saveAnalysisStep('captions', e.target.checked)}
            />
            AI captions —{' '}
            <button type="button" className="button-secondary" style={{ display: 'inline', padding: 0, border: 'none', background: 'none', textDecoration: 'underline' }} onClick={scrollToCaptions}>
              configure in Captions
            </button>
          </label>
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={draft.autoAnalyzeOnScan}
              disabled={saving}
              onChange={(e) => void save({ autoAnalyzeOnScan: e.target.checked })}
            />
            Auto-analyze new photos after scan
          </label>
        </div>
      </div>
    </section>
  );
}
