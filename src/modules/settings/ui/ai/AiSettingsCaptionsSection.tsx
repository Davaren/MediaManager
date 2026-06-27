import { useState } from 'react';
import { api } from '../../../../api';
import type { AiCapabilityStatus, AiSettings } from '../../../../shared/types';
import {
  DEFAULT_CAPTION_PROMPT,
  stripCaptionOutputFormatSuffix,
} from '../../../../shared/types';
import { mergeAiCapabilities } from '../../../../shared/aiCapabilities';
import { connectionKindEnabled } from '../../../../shared/aiProviders';
import { resolveAnalysisSteps } from '../../../../shared/analysisSteps';
import AiCapabilityCard from './AiCapabilityCard';
import AiProviderConnectionForm from './AiProviderConnectionForm';
import {
  copyConnectionFrom,
  getCaptioning,
  patchCapability,
  statusPill,
} from './aiSettingsHelpers';

interface Props {
  draft: AiSettings;
  settings: AiSettings;
  saving: boolean;
  save: (partial: Partial<AiSettings>) => Promise<void>;
  setDraft: React.Dispatch<React.SetStateAction<AiSettings>>;
  capabilityStatus: AiCapabilityStatus | null;
  refreshStatus: () => void;
}

export default function AiSettingsCaptionsSection({
  draft,
  settings,
  saving,
  save,
  setDraft,
  capabilityStatus,
  refreshStatus,
}: Props) {
  const [testMessage, setTestMessage] = useState<string | null>(null);
  const captioning = getCaptioning(draft);
  const caps = mergeAiCapabilities(draft.aiCapabilities);
  const enabled = caps.visionCaptions;
  const pill = statusPill(capabilityStatus?.visionCaptions);
  const analysisSteps = resolveAnalysisSteps(draft);

  const patchCaptioning = (partial: Partial<typeof captioning>) => {
    const next = { ...captioning, ...partial };
    if (partial.provider) {
      next.provider = { ...captioning.provider, ...partial.provider };
    }
    setDraft((d) => ({ ...d, captioning: next }));
  };

  const commitCaptioning = (
    provider?: import('../../../../shared/aiProviders').AiProviderConnection,
  ) => {
    const next = provider ? { ...captioning, provider } : getCaptioning(draft);
    const saved = getCaptioning(settings);
    if (JSON.stringify(next) === JSON.stringify(saved)) return;
    void save({ captioning: next });
  };

  const toggleEnabled = (on: boolean) => {
    const patch = patchCapability(draft, 'visionCaptions', on);
    if (on && !connectionKindEnabled(captioning.provider)) {
      patch.captioning = {
        ...captioning,
        provider: { kind: 'openai', baseUrl: 'https://api.openai.com/v1', useSharedApiKey: true },
      };
    }
    void save(patch);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const testConnection = async () => {
    setTestMessage('Checking…');
    try {
      if (typeof api.getAiCapabilityStatus === 'function') {
        const status = await api.getAiCapabilityStatus();
        const entry = status.visionCaptions;
        if (entry?.available) {
          setTestMessage(
            entry.visionModel
              ? `Connected — vision: ${entry.visionModel}, caption: ${entry.model ?? '—'}`
              : `Connected — ${entry.model ?? 'ready'}`,
          );
        } else {
          setTestMessage(entry?.error ?? 'Not connected');
        }
      } else {
        refreshStatus();
        setTestMessage('Status refreshed');
      }
    } catch (err) {
      setTestMessage(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <section id="ai-settings-captions" aria-labelledby="ai-settings-captions-title">
      <h3 id="ai-settings-captions-title" className="settings-section-title">
        Captions
      </h3>
      <p className="settings-section-desc">
        Batch photo captions during analyze — separate from the Library Assistant chat provider.
      </p>

      <AiCapabilityCard
        title="AI captions"
        description="Generate CAPTION:/TAGS: during analyze using your captioning provider."
        enabled={enabled}
        onEnabledChange={toggleEnabled}
        disabled={saving}
        statusLabel={pill.label}
        statusVariant={pill.variant}
      >
        <AiProviderConnectionForm
          modality="captioning"
          connection={captioning.provider}
          hasStoredApiKey={settings.hasRemoteLlmApiKey}
          showVisionModel={captioning.provider.kind === 'ollama'}
          onChange={(provider) => patchCaptioning({ provider })}
          onCommit={(provider) => commitCaptioning(provider)}
          disabled={saving}
        />

        <div className="settings-field-group">
          <label className="wizard-check">
            <input
              type="checkbox"
              checked={analysisSteps.captions}
              disabled={saving || !enabled}
              onChange={(e) => {
                const next = { ...draft.analysisSteps, captions: e.target.checked };
                void save({
                  analysisSteps: next,
                  aiCapabilities: { ...draft.aiCapabilities, visionCaptions: e.target.checked },
                });
              }}
            />
            Include in analyze (default analysis step)
          </label>
          <p className="metadata-hint">
            Also controlled in Library analysis → Default analysis steps
          </p>
        </div>

        <label className="metadata-field ai-settings-checkbox">
          <input
            type="checkbox"
            checked={captioning.useForNsfwVisionFallback !== false}
            disabled={saving}
            onChange={(e) => {
              patchCaptioning({ useForNsfwVisionFallback: e.target.checked });
              void save({
                captioning: {
                  ...captioning,
                  useForNsfwVisionFallback: e.target.checked,
                },
              });
            }}
          />
          <span>Use captioning provider for NSFW vision fallback when local NSFW model unavailable</span>
        </label>

        <div className="settings-prompt-actions">
          <label className="metadata-field">
            <span>Copy connection from</span>
            <select
              disabled={saving}
              defaultValue=""
              onChange={(e) => {
                const src = e.target.value;
                if (!src) return;
                const conn = copyConnectionFrom(
                  draft,
                  src as 'chat' | 'captioning',
                );
                patchCaptioning({ provider: conn });
                void save({ captioning: { ...captioning, provider: conn } });
                e.target.value = '';
              }}
            >
              <option value="">Choose…</option>
              <option value="chat">Library Assistant chat</option>
            </select>
          </label>
          <button
            type="button"
            className="button-secondary"
            disabled={saving}
            onClick={testConnection}
          >
            Test connection
          </button>
        </div>
        {testMessage && <p className="settings-section-desc">{testMessage}</p>}

        <details className="settings-prompt-preview">
          <summary>Advanced — caption prompt</summary>
          <label className="metadata-field settings-prompt-field">
            <textarea
              rows={5}
              value={stripCaptionOutputFormatSuffix(
                captioning.captionPrompt ?? draft.captionPrompt ?? DEFAULT_CAPTION_PROMPT,
              )}
              disabled={saving}
              onChange={(e) =>
                setDraft((d) => ({
                  ...d,
                  captioning: {
                    ...getCaptioning(d),
                    captionPrompt: e.target.value,
                  },
                }))
              }
              onBlur={() => {
                const value =
                  stripCaptionOutputFormatSuffix(
                    captioning.captionPrompt ?? draft.captionPrompt ?? DEFAULT_CAPTION_PROMPT,
                  ) || DEFAULT_CAPTION_PROMPT;
                const saved =
                  stripCaptionOutputFormatSuffix(
                    settings.captioning?.captionPrompt ??
                      settings.captionPrompt ??
                      DEFAULT_CAPTION_PROMPT,
                  ) || DEFAULT_CAPTION_PROMPT;
                if (value !== saved) {
                  void save({
                    captioning: { ...captioning, captionPrompt: value },
                    captionPrompt: value,
                  });
                }
              }}
            />
          </label>
        </details>
      </AiCapabilityCard>
    </section>
  );
}
