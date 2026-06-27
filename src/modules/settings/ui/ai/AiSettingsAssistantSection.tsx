import { useMemo, useRef } from 'react';
import { progressPercent } from '../../../../shared/progressLabel';
import type { AiCapabilityStatus, AiProgress, AiSettings, ModelInstallStatus } from '../../../../shared/types';
import { DEFAULT_AGENT_PROMPT } from '../../../../shared/types';
import { mergeAiCapabilities } from '../../../../shared/aiCapabilities';
import { supportsLibraryAssistant } from '../../../../platform';
import { buildAssistantLlmPrompt } from '../../../../shared/agentPrompt';
import AgentToolsSettings from '../../../../components/AgentToolsSettings';
import AiCapabilityCard from './AiCapabilityCard';
import AiProviderConnectionForm from './AiProviderConnectionForm';
import {
  copyConnectionFrom,
  getModalityProvider,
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
  installStatus: ModelInstallStatus | null;
  downloadingEmbeddedChat: boolean;
  embeddedChatProgress: AiProgress | null;
  onDownloadEmbeddedChat: () => void;
}

function effectiveAgentPrompt(ai: AiSettings): string {
  return ai.agentPrompt?.trim() || DEFAULT_AGENT_PROMPT;
}

export default function AiSettingsAssistantSection({
  draft,
  settings,
  saving,
  save,
  setDraft,
  capabilityStatus,
  installStatus,
  downloadingEmbeddedChat,
  embeddedChatProgress,
  onDownloadEmbeddedChat,
}: Props) {
  const caps = mergeAiCapabilities(draft.aiCapabilities);
  const agentPromptPreview = useMemo(() => buildAssistantLlmPrompt(draft, [], []), [draft]);

  const patchModality = (
    modality: 'chat' | 'imageGeneration' | 'videoGeneration' | 'tts' | 'voiceRealtime',
    provider: import('../../../../shared/aiProviders').AiProviderConnection,
  ) => {
    setDraft((d) => ({
      ...d,
      aiModalityProviders: {
        ...d.aiModalityProviders,
        [modality]: { provider },
      },
    }));
  };

  const commitModality = (
    modality: 'chat' | 'imageGeneration' | 'videoGeneration' | 'tts' | 'voiceRealtime',
    provider?: import('../../../../shared/aiProviders').AiProviderConnection,
  ) => {
    const resolved = provider ?? getModalityProvider(draft, modality);
    const saved = getModalityProvider(settings, modality);
    if (JSON.stringify(resolved) === JSON.stringify(saved)) return;
    void save({
      aiModalityProviders: {
        ...settings.aiModalityProviders,
        ...draft.aiModalityProviders,
        [modality]: { provider: resolved },
      },
    });
  };

  const toggleCap = (id: Parameters<typeof patchCapability>[1], on: boolean) => {
    const patch = patchCapability(draft, id, on);
    void save(patch);
    setDraft((d) => ({ ...d, ...patch }));
  };

  const agentPromptTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const scheduleAgentPromptSave = (value: string) => {
    if (agentPromptTimer.current) clearTimeout(agentPromptTimer.current);
    agentPromptTimer.current = setTimeout(() => {
      agentPromptTimer.current = null;
      const saved = effectiveAgentPrompt(settings);
      if (value.trim() !== saved) void save({ agentPrompt: value });
    }, 600);
  };

  const commitAgentPrompt = (value: string) => {
    if (agentPromptTimer.current) {
      clearTimeout(agentPromptTimer.current);
      agentPromptTimer.current = null;
    }
    const saved = effectiveAgentPrompt(settings);
    if (value.trim() !== saved) void save({ agentPrompt: value });
  };

  if (!supportsLibraryAssistant()) {
    return null;
  }

  const chatProvider = getModalityProvider(draft, 'chat');
  const showEmbeddedDownload = chatProvider.kind === 'embedded';
  const embeddedInstallProgress =
    embeddedChatProgress ??
    (downloadingEmbeddedChat ? installStatus?.embeddedChatDownloadProgress : undefined);
  const embeddedProgressPct =
    embeddedInstallProgress && embeddedInstallProgress.total > 0
      ? progressPercent({ done: embeddedInstallProgress.done, total: embeddedInstallProgress.total })
      : null;
  const chatPill = statusPill(capabilityStatus?.libraryAssistantChat);
  const imagePill = statusPill(capabilityStatus?.imageGeneration);
  const videoPill = statusPill(capabilityStatus?.videoGeneration);
  const ttsPill = statusPill(capabilityStatus?.tts);
  const voicePill = statusPill(capabilityStatus?.voiceRealtime);

  return (
    <section id="ai-settings-assistant" aria-labelledby="ai-settings-assistant-title">
      <h3 id="ai-settings-assistant-title" className="settings-section-title">
        Library Assistant
      </h3>
      <p className="settings-section-desc">
        Open with <kbd>Ctrl</kbd>+<kbd>/</kbd> (<kbd>⌘</kbd>+<kbd>/</kbd> on macOS) or the ✦ button.
        <strong> Library search</strong> works without a chat model; enable <strong>Chat</strong> for open-ended questions and actions.
      </p>

      <div className="ai-assistant-modality-grid">
        <AiCapabilityCard
          title="Library search"
          description="Natural-language search via assistant and Search Hub (Ctrl+K). No model download required."
          enabled={caps.libraryAssistantSearch}
          onEnabledChange={(on) => toggleCap('libraryAssistantSearch', on)}
          disabled={saving}
          statusLabel={caps.libraryAssistantSearch ? '● Ready' : '○ Off'}
          statusVariant={caps.libraryAssistantSearch ? 'ok' : 'off'}
        />
        <AiCapabilityCard
          title="Chat"
          description="Open-ended assistant, library actions, and generation (requires a chat model)."
          enabled={caps.libraryAssistantChat}
          onEnabledChange={(on) => toggleCap('libraryAssistantChat', on)}
          disabled={saving}
          statusLabel={chatPill.label}
          statusVariant={chatPill.variant}
        >
          <AiProviderConnectionForm
            modality="chat"
            connection={getModalityProvider(draft, 'chat')}
            hasStoredApiKey={settings.hasRemoteLlmApiKey}
            modelLabel="Chat model"
            onChange={(provider) => patchModality('chat', provider)}
            onCommit={(provider) => commitModality('chat', provider)}
            disabled={saving}
          />
          {showEmbeddedDownload && (
            <div className="ai-model-install-row">
              <p className="metadata-hint">
                {installStatus?.embeddedChatReady
                  ? `${installStatus.embeddedChatModel ?? 'Gemma'} is ready on this device.`
                  : `Download ${installStatus?.embeddedChatModel ?? 'Gemma'} (~${Math.round((installStatus?.embeddedChatBytes ?? 200_000_000) / 1_000_000)}MB+ on first use).`}
              </p>
              <button
                type="button"
                className="button-secondary"
                disabled={saving || downloadingEmbeddedChat || installStatus?.embeddedChatReady}
                onClick={onDownloadEmbeddedChat}
              >
                {downloadingEmbeddedChat
                  ? embeddedProgressPct != null
                    ? `Downloading… ${embeddedProgressPct}%`
                    : 'Downloading…'
                  : installStatus?.embeddedChatReady
                    ? 'Downloaded'
                    : 'Download Gemma model'}
              </button>
              {downloadingEmbeddedChat && embeddedInstallProgress && (
                <p className="metadata-hint">
                  {embeddedInstallProgress.label}
                  {embeddedInstallProgress.total > 0
                    ? ` (${Math.round(embeddedInstallProgress.done / 1_000_000)} / ${Math.round(embeddedInstallProgress.total / 1_000_000)} MB)`
                    : ''}
                </p>
              )}
            </div>
          )}
        </AiCapabilityCard>

        <AiCapabilityCard
          title="Image generation"
          description="Create images from assistant prompts (Imagine tool)."
          enabled={caps.imageGeneration}
          onEnabledChange={(on) => toggleCap('imageGeneration', on)}
          disabled={saving}
          statusLabel={imagePill.label}
          statusVariant={imagePill.variant}
        >
          <AiProviderConnectionForm
            modality="imageGeneration"
            connection={getModalityProvider(draft, 'imageGeneration')}
            hasStoredApiKey={settings.hasRemoteLlmApiKey}
            modelLabel="Image model"
            onChange={(provider) => patchModality('imageGeneration', provider)}
            onCommit={(provider) => commitModality('imageGeneration', provider)}
            disabled={saving}
          />
        </AiCapabilityCard>

        <AiCapabilityCard
          title="Video generation"
          description="Create short videos from assistant prompts (Grok Imagine Video)."
          enabled={caps.videoGeneration}
          onEnabledChange={(on) => toggleCap('videoGeneration', on)}
          disabled={saving}
          statusLabel={videoPill.label}
          statusVariant={videoPill.variant}
        >
          <AiProviderConnectionForm
            modality="videoGeneration"
            connection={getModalityProvider(draft, 'videoGeneration')}
            hasStoredApiKey={settings.hasRemoteLlmApiKey}
            modelLabel="Video model"
            onChange={(provider) => patchModality('videoGeneration', provider)}
            onCommit={(provider) => commitModality('videoGeneration', provider)}
            disabled={saving}
          />
          <label className="metadata-field">
            <span>Duration (seconds)</span>
            <input
              type="number"
              min={1}
              max={15}
              value={draft.xaiVideoDuration ?? 5}
              disabled={saving}
              onChange={(e) =>
                setDraft((d) => ({ ...d, xaiVideoDuration: Number(e.target.value) || 5 }))
              }
              onBlur={() => {
                if (draft.xaiVideoDuration !== settings.xaiVideoDuration) {
                  void save({ xaiVideoDuration: draft.xaiVideoDuration });
                }
              }}
            />
          </label>
          <label className="metadata-field">
            <span>Aspect ratio</span>
            <select
              value={draft.xaiVideoAspectRatio ?? '16:9'}
              disabled={saving}
              onChange={(e) => {
                const value = e.target.value;
                setDraft((d) => ({ ...d, xaiVideoAspectRatio: value }));
                void save({ xaiVideoAspectRatio: value });
              }}
            >
              <option value="16:9">16:9</option>
              <option value="9:16">9:16</option>
              <option value="1:1">1:1</option>
              <option value="4:3">4:3</option>
              <option value="3:4">3:4</option>
            </select>
          </label>
          <label className="metadata-field">
            <span>Resolution</span>
            <select
              value={draft.xaiVideoResolution ?? '720p'}
              disabled={saving}
              onChange={(e) => {
                const value = e.target.value;
                setDraft((d) => ({ ...d, xaiVideoResolution: value }));
                void save({ xaiVideoResolution: value });
              }}
            >
              <option value="480p">480p</option>
              <option value="720p">720p</option>
            </select>
          </label>
        </AiCapabilityCard>

        <AiCapabilityCard
          title="Text-to-speech"
          description="Speak assistant replies aloud."
          enabled={caps.tts}
          onEnabledChange={(on) => toggleCap('tts', on)}
          disabled={saving}
          statusLabel={ttsPill.label}
          statusVariant={ttsPill.variant}
        >
          <AiProviderConnectionForm
            modality="tts"
            connection={getModalityProvider(draft, 'tts')}
            hasStoredApiKey={settings.hasRemoteLlmApiKey}
            modelLabel="Voice"
            onChange={(provider) => patchModality('tts', provider)}
            onCommit={(provider) => commitModality('tts', provider)}
            disabled={saving}
          />
          <label className="metadata-field">
            <span>xAI voice ID</span>
            <input
              type="text"
              value={draft.xaiTtsVoiceId ?? 'eve'}
              disabled={saving}
              onChange={(e) => setDraft((d) => ({ ...d, xaiTtsVoiceId: e.target.value }))}
              onBlur={() => {
                if (draft.xaiTtsVoiceId !== settings.xaiTtsVoiceId) {
                  void save({ xaiTtsVoiceId: draft.xaiTtsVoiceId });
                }
              }}
            />
          </label>
          <label className="metadata-field ai-settings-checkbox">
            <input
              type="checkbox"
              checked={draft.assistantAutoSpeak === true}
              disabled={saving}
              onChange={(e) => void save({ assistantAutoSpeak: e.target.checked })}
            />
            <span>Auto-speak new assistant replies</span>
          </label>
        </AiCapabilityCard>

        <AiCapabilityCard
          title="Voice mode"
          description="Realtime speech-to-speech assistant (xAI)."
          enabled={caps.voiceRealtime}
          onEnabledChange={(on) => toggleCap('voiceRealtime', on)}
          disabled={saving}
          statusLabel={voicePill.label}
          statusVariant={voicePill.variant}
        >
          <AiProviderConnectionForm
            modality="voiceRealtime"
            connection={getModalityProvider(draft, 'voiceRealtime')}
            hasStoredApiKey={settings.hasRemoteLlmApiKey}
            modelLabel="Realtime model"
            onChange={(provider) => patchModality('voiceRealtime', provider)}
            onCommit={(provider) => commitModality('voiceRealtime', provider)}
            disabled={saving}
          />
        </AiCapabilityCard>
      </div>

      <details className="settings-prompt-preview" style={{ marginTop: 'var(--space-4)' }}>
        <summary>Assistant tools</summary>
        <AgentToolsSettings
          settings={draft}
          disabled={saving}
          onChange={(agentEnabledTools) => {
            setDraft((d) => ({ ...d, agentEnabledTools }));
            void save({ agentEnabledTools });
          }}
        />
      </details>

      <details className="settings-prompt-preview" style={{ marginTop: 'var(--space-3)' }}>
        <summary>Advanced — assistant instructions</summary>
        <label className="metadata-field settings-prompt-field">
          <textarea
            rows={8}
            value={effectiveAgentPrompt(draft)}
            disabled={saving}
            onChange={(e) => {
              setDraft((d) => ({ ...d, agentPrompt: e.target.value }));
              scheduleAgentPromptSave(e.target.value);
            }}
            onBlur={() => {
              commitAgentPrompt(effectiveAgentPrompt(draft));
            }}
          />
          <div className="settings-prompt-actions">
            {effectiveAgentPrompt(draft) !== DEFAULT_AGENT_PROMPT && (
              <button
                type="button"
                className="button-secondary"
                disabled={saving}
                onClick={() => void save({ agentPrompt: DEFAULT_AGENT_PROMPT })}
              >
                Reset to default
              </button>
            )}
            <button
              type="button"
              className="button-secondary"
              disabled={saving}
              onClick={() => {
                const conn = copyConnectionFrom(draft, 'chat');
                patchModality('imageGeneration', conn);
                commitModality('imageGeneration');
              }}
            >
              Copy chat connection to image gen
            </button>
          </div>
          <details className="settings-prompt-preview">
            <summary>Preview full system prompt</summary>
            <pre className="settings-prompt-preview-body">{agentPromptPreview}</pre>
          </details>
        </label>
      </details>
    </section>
  );
}
