import { useEffect, useRef, useState } from 'react';
import { api } from '../../../../api';
import type { AiModality, AiProviderConnection } from '../../../../shared/aiProviders';
import {
  AI_PROVIDER_PRESETS,
  defaultConnectionForPreset,
  presetIdForProviderKind,
  presetsForModality,
  type AiProviderKind,
} from '../../../../shared/aiProviders';
import type { OllamaInstalledModel, RemoteLlmPreset } from '../../../../shared/types';
import ComfyuiConnectionFields from './ComfyuiConnectionFields';
import GenerationTimeoutField from './GenerationTimeoutField';

const TEXT_COMMIT_MS = 600;

interface OllamaModelSelectProps {
  label: string;
  value: string;
  placeholder?: string;
  hint?: string;
  baseUrl?: string;
  disabled?: boolean;
  filter?: (model: OllamaInstalledModel) => boolean;
  onDraft: (value: string) => void;
  onCommit: (value: string) => void;
}

function OllamaModelSelect({
  label,
  value,
  placeholder,
  hint,
  baseUrl,
  disabled,
  filter,
  onDraft,
  onCommit,
}: OllamaModelSelectProps) {
  const [models, setModels] = useState<OllamaInstalledModel[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    void api
      .getOllamaModels(baseUrl)
      .then((result) => {
        if (cancelled) return;
        setModels(result.models);
        setError(result.error ?? null);
      })
      .catch((err) => {
        if (cancelled) return;
        setModels([]);
        setError(err instanceof Error ? err.message : String(err));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [baseUrl, refreshKey]);

  const filtered = filter ? models.filter(filter) : models;
  const optionNames = filtered.map((m) => m.name);
  if (value && !optionNames.includes(value)) {
    optionNames.unshift(value);
  }

  const statusHint =
    !loading && !error && filtered.length > 0
      ? `${filtered.length} model${filtered.length === 1 ? '' : 's'} from Ollama`
      : undefined;

  return (
    <label className="metadata-field">
      <span className="ai-ollama-model-label-row">
        <span>{label}</span>
        <button
          type="button"
          className="button-secondary ai-ollama-model-refresh"
          disabled={disabled || loading}
          onClick={() => setRefreshKey((k) => k + 1)}
          title="Refresh model list from Ollama"
        >
          {loading ? 'Loading…' : 'Refresh'}
        </button>
      </span>
      <select
        value={value}
        disabled={disabled || loading}
        onChange={(e) => {
          const next = e.target.value;
          onDraft(next);
          onCommit(next);
        }}
      >
        <option value="">
          {loading ? 'Loading models from Ollama…' : placeholder ?? 'Select a model'}
        </option>
        {optionNames.map((name) => (
          <option key={name} value={name}>
            {name}
          </option>
        ))}
      </select>
      {error && <span className="metadata-hint">{error}</span>}
      {statusHint && <span className="metadata-hint">{statusHint}</span>}
      {hint && <span className="metadata-hint">{hint}</span>}
    </label>
  );
}

interface Props {
  modality: AiModality;
  connection: AiProviderConnection;
  /** Update local draft while typing. */
  onChange: (connection: AiProviderConnection) => void;
  /** Persist draft to server (text fields auto-save after typing pauses; discrete controls save immediately). */
  onCommit?: (connection: AiProviderConnection) => void;
  disabled?: boolean;
  hasStoredApiKey?: boolean;
  modelLabel?: string;
  showVisionModel?: boolean;
}

export default function AiProviderConnectionForm({
  modality,
  connection,
  onChange,
  onCommit,
  disabled,
  hasStoredApiKey,
  modelLabel = 'Model',
  showVisionModel,
}: Props) {
  const presets = presetsForModality(modality);
  const activePresetId = presetIdForProviderKind(connection.kind);
  const activePreset =
    presets.find((p) => p.id === activePresetId) ??
    AI_PROVIDER_PRESETS.find((p) => p.id === activePresetId) ??
    presets[0];
  const commitTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (commitTimer.current) clearTimeout(commitTimer.current);
    },
    [],
  );

  const commitConnection = (next: AiProviderConnection) => {
    if (commitTimer.current) {
      clearTimeout(commitTimer.current);
      commitTimer.current = null;
    }
    onChange(next);
    onCommit?.(next);
  };

  const draftConnection = (next: AiProviderConnection) => {
    onChange(next);
    if (!onCommit || disabled) return;
    if (commitTimer.current) clearTimeout(commitTimer.current);
    commitTimer.current = setTimeout(() => {
      commitTimer.current = null;
      onCommit(next);
    }, TEXT_COMMIT_MS);
  };

  const applyPreset = (presetId: string) => {
    const next = defaultConnectionForPreset(presetId as AiProviderKind | RemoteLlmPreset, modality);
    commitConnection({
      ...next,
      apiKey: connection.useSharedApiKey ? undefined : connection.apiKey,
      useSharedApiKey: connection.useSharedApiKey,
    });
  };

  const isComfyui = connection.kind === 'comfyui';
  const effectiveModelLabel =
    isComfyui && (modality === 'imageGeneration' || modality === 'videoGeneration')
      ? 'Workflow preset id'
      : modelLabel;

  return (
    <div className="ai-provider-panel">
      <label className="metadata-field">
        <span>Provider</span>
        <select
          value={activePresetId}
          disabled={disabled}
          onChange={(e) => {
            const id = e.target.value;
            if (!id) {
              onChange({ kind: 'none' });
              return;
            }
            applyPreset(id);
          }}
        >
          <option value="">Off</option>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        {activePreset?.description && (
          <span className="metadata-hint">{activePreset.description}</span>
        )}
      </label>

      {connection.kind !== 'none' && (
        <>
          {connection.kind !== 'xai' && connection.kind !== 'embedded' && (
            <label className="metadata-field">
              <span>API base URL</span>
              <input
                type="text"
                value={connection.baseUrl ?? ''}
                disabled={disabled}
                onChange={(e) => draftConnection({ ...connection, baseUrl: e.target.value })}
                onBlur={(e) =>
                  commitConnection({ ...connection, baseUrl: e.target.value })
                }
              />
            </label>
          )}
          {connection.kind === 'xai' && (
            <p className="settings-section-desc">Base URL: https://api.x.ai/v1</p>
          )}
          {isComfyui && (modality === 'imageGeneration' || modality === 'videoGeneration') ? (
            <>
              <ComfyuiConnectionFields
                modality={modality}
                connection={connection}
                disabled={disabled}
                onDraft={draftConnection}
                onCommit={commitConnection}
              />
              <GenerationTimeoutField
                modality={modality}
                connection={connection}
                disabled={disabled}
                onDraft={draftConnection}
                onCommit={commitConnection}
              />
            </>
          ) : (
            <>
              {(showVisionModel || connection.kind === 'ollama') && modality === 'captioning' && (
                connection.kind === 'ollama' ? (
                  <OllamaModelSelect
                    label="Vision model (image step)"
                    value={connection.visionModel ?? ''}
                    placeholder={activePreset?.defaultVisionModel}
                    hint={activePreset?.visionModelHint}
                    baseUrl={connection.baseUrl}
                    disabled={disabled}
                    filter={(m) => m.capabilities.includes('vision')}
                    onDraft={(visionModel) => draftConnection({ ...connection, visionModel })}
                    onCommit={(visionModel) => commitConnection({ ...connection, visionModel })}
                  />
                ) : (
                  <label className="metadata-field">
                    <span>Vision model (image step)</span>
                    <input
                      type="text"
                      value={connection.visionModel ?? ''}
                      placeholder={activePreset?.defaultVisionModel}
                      disabled={disabled}
                      onChange={(e) => draftConnection({ ...connection, visionModel: e.target.value })}
                      onBlur={(e) =>
                        commitConnection({ ...connection, visionModel: e.target.value })
                      }
                    />
                    {activePreset?.visionModelHint && (
                      <span className="metadata-hint">{activePreset.visionModelHint}</span>
                    )}
                  </label>
                )
              )}
              {connection.kind === 'embedded' ? (
                <p className="metadata-hint">
                  Uses on-device Gemma (auto: 270M; set gemma-3-1b for Quality). Download the model
                  below when prompted.
                </p>
              ) : connection.kind === 'ollama' ? (
                <OllamaModelSelect
                  label={
                    modality === 'captioning'
                      ? 'Caption model (text step)'
                      : effectiveModelLabel
                  }
                  value={connection.model ?? ''}
                  placeholder={activePreset?.defaultModels[modality]}
                  hint={
                    modality === 'captioning'
                      ? activePreset?.captionModelHint
                      : activePreset?.agentModelHint
                  }
                  baseUrl={connection.baseUrl}
                  disabled={disabled}
                  onDraft={(model) => draftConnection({ ...connection, model })}
                  onCommit={(model) => commitConnection({ ...connection, model })}
                />
              ) : (
                <label className="metadata-field">
                  <span>{effectiveModelLabel}</span>
                  <input
                    type="text"
                    value={connection.model ?? ''}
                    placeholder={activePreset?.defaultModels[modality]}
                    disabled={disabled}
                    onChange={(e) => draftConnection({ ...connection, model: e.target.value })}
                    onBlur={(e) => commitConnection({ ...connection, model: e.target.value })}
                  />
                  {activePreset?.captionModelHint && modality === 'captioning' && (
                    <span className="metadata-hint">{activePreset.captionModelHint}</span>
                  )}
                  {activePreset?.agentModelHint && modality === 'chat' && (
                    <span className="metadata-hint">{activePreset.agentModelHint}</span>
                  )}
                </label>
              )}
            </>
          )}
          {!isComfyui &&
            (modality === 'imageGeneration' || modality === 'videoGeneration') && (
              <GenerationTimeoutField
                modality={modality}
                connection={connection}
                disabled={disabled}
                onDraft={draftConnection}
                onCommit={commitConnection}
              />
            )}
          {!isComfyui && connection.kind !== 'embedded' && connection.kind !== 'ollama' && (
            <>
              <label className="metadata-field ai-settings-checkbox">
                <input
                  type="checkbox"
                  checked={connection.useSharedApiKey !== false}
                  disabled={disabled}
                  onChange={(e) => {
                    commitConnection({
                      ...connection,
                      useSharedApiKey: e.target.checked,
                      apiKey: e.target.checked ? undefined : connection.apiKey,
                    });
                  }}
                />
                <span>Use shared API key</span>
              </label>
              {connection.useSharedApiKey === false && (
                <label className="metadata-field">
                  <span>API key</span>
                  <input
                    type="password"
                    value={connection.apiKey ?? ''}
                    placeholder={hasStoredApiKey ? '••••••••' : undefined}
                    disabled={disabled}
                    onChange={(e) => draftConnection({ ...connection, apiKey: e.target.value })}
                    onBlur={(e) =>
                      commitConnection({ ...connection, apiKey: e.target.value })
                    }
                  />
                </label>
              )}
            </>
          )}
        </>
      )}
    </div>
  );
}
