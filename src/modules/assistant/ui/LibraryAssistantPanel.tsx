import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { ensurePendingGenerationBlocks, hasPendingGenerationBlock } from '../../../lib/ensurePendingGenerationBlocks';
import { supportsLibraryAssistant } from '../../../platform';
import { bypassStartupAiStatus } from '../../../shared/startupBypass';
import { useSettingsQuery } from '../../../hooks/useSettingsQuery';
import { usePeopleQuery } from '../../../hooks/useDataQueries';
import { useXaiVoiceSession } from '../../../hooks/useXaiVoiceSession';
import type {
  AgentProviderStatus,
  AssistantChatMessage,
  AssistantChatResponse,
  AssistantGeneratedMedia,
  AssistantScreenContext,
  AssistantSessionState,
  PhotosQueryOptions,
} from '../../../shared/types';
import type { AssistantMessageBlock } from '../../../shared/agentBlocks';
import { scopeLocationIdsFromContext } from '../../../shared/assistantContext';
import { agentProviderStatusFromCapabilities } from '../../../shared/assistantProviderStatus';
import AssistantGeneratedImage from './AssistantGeneratedImage';
import AssistantGeneratedVideo from './AssistantGeneratedVideo';
import AssistantMessageBlocks from './assistant/AssistantMessage';
import RecentPromptsCollapsible from './assistant/RecentPromptsCollapsible';
import '../../../styles/components/assistant.css';

type DisplayMessage = AssistantChatMessage & {
  generatedMedia?: AssistantGeneratedMedia;
  blocks?: AssistantMessageBlock[];
};

const EXAMPLE_PROMPTS = [
  'Photos of Sarah',
  'Beach vacation photos',
  'Pictures with faces',
  'Videos from last year',
];

function AssistantIcon() {
  return (
    <svg className="assistant-icon" viewBox="0 0 24 24" aria-hidden>
      <path
        d="M12 3l1.4 4.3H18l-3.6 2.6 1.4 4.3L12 11.6 8.2 14.2l1.4-4.3L6 7.3h4.6L12 3z"
        fill="currentColor"
        opacity="0.9"
      />
      <path
        d="M19 14.5a2.5 2.5 0 0 1 0 5H17v1.5a1 1 0 0 1-2 0V19.5h-1a2.5 2.5 0 0 1 0-5h1v-1.5a1 1 0 0 1 2 0v1.5h2z"
        fill="currentColor"
        opacity="0.75"
      />
    </svg>
  );
}

function SendIcon() {
  return (
    <svg viewBox="0 0 24 24" aria-hidden>
      <path
        d="M22 2 11 13M22 2l-7 20-4-9-9-4 20-7z"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

function SpeakButton({ text, disabled }: { text: string; disabled?: boolean }) {
  const [speaking, setSpeaking] = useState(false);
  const audioRef = useRef<HTMLAudioElement | null>(null);

  const speak = async () => {
    if (speaking || disabled || typeof api.synthesizeAssistantTts !== 'function') return;
    setSpeaking(true);
    try {
      const { audioBase64, mimeType } = await api.synthesizeAssistantTts(text);
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      audioRef.current = audio;
      audio.onended = () => setSpeaking(false);
      await audio.play();
    } catch {
      setSpeaking(false);
    }
  };

  useEffect(() => () => audioRef.current?.pause(), []);

  return (
    <button
      type="button"
      className="ai-assistant-speak-btn"
      disabled={disabled || speaking}
      onClick={() => void speak()}
      aria-label="Speak reply"
    >
      {speaking ? '…' : '🔊'}
    </button>
  );
}

function TypingIndicator() {
  return (
    <div className="assistant-typing" aria-hidden>
      <span />
      <span />
      <span />
    </div>
  );
}

interface Props {
  onApplyFilters?: (
    filters: Partial<PhotosQueryOptions>,
    resultCount?: number,
    suggestedSimilar?: AssistantChatResponse['suggestedSimilar'],
  ) => void;
  onExportResults?: (
    response: Pick<AssistantChatResponse, 'suggestedFilters' | 'suggestedSimilar' | 'resultCount'>,
  ) => void;
  leadingSlot?: React.ReactNode;
  variant?: 'page' | 'drawer';
  getAssistantContext?: () => AssistantScreenContext;
}

export default function LibraryAssistantPanel({
  onApplyFilters,
  onExportResults,
  leadingSlot,
  variant = 'page',
  getAssistantContext,
}: Props) {
  const [messages, setMessages] = useState<DisplayMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentProviderStatus | null>(null);
  const [assistantAutoSpeak, setAssistantAutoSpeak] = useState(false);
  const [ttsAvailable, setTtsAvailable] = useState(false);
  const [voiceAvailable, setVoiceAvailable] = useState(false);
  const [sessionState, setSessionState] = useState<AssistantSessionState | undefined>();
  const [confirmBusy, setConfirmBusy] = useState(false);
  const transcriptRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLTextAreaElement>(null);

  const { data: people = [] } = usePeopleQuery();

  const resizeInput = useCallback(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = `${Math.min(el.scrollHeight, 120)}px`;
  }, []);

  const applyPromptToInput = useCallback(
    (text: string) => {
      const trimmed = text.trim();
      if (!trimmed || busy) return;
      setInput(trimmed);
      requestAnimationFrame(() => {
        resizeInput();
        inputRef.current?.focus();
      });
    },
    [busy, resizeInput],
  );

  const recentPrompts = useMemo(() => {
    const seen = new Set<string>();
    const prompts: string[] = [];
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (msg.role !== 'user') continue;
      const text = msg.content.trim();
      if (!text || seen.has(text)) continue;
      seen.add(text);
      prompts.push(text);
      if (prompts.length >= 6) break;
    }
    return prompts;
  }, [messages]);
  const voice = useXaiVoiceSession();
  const { data: appSettings } = useSettingsQuery();
  const assistantSettingsKey = useMemo(
    () =>
      appSettings?.ai
        ? JSON.stringify({
            chat: appSettings.ai.aiModalityProviders?.chat?.provider,
            prompt: appSettings.ai.agentPrompt,
            tools: appSettings.ai.agentEnabledTools,
            enabled: appSettings.ai.aiCapabilities?.libraryAssistantChat,
          })
        : '',
    [appSettings?.ai],
  );

  const refreshStatus = useCallback(() => {
    if (!supportsLibraryAssistant()) return;
    if (bypassStartupAiStatus()) return;
    if (typeof api.getAiCapabilityStatus !== 'function') {
      setAgentStatus({
        provider: 'none',
        available: false,
        error: 'Assistant API unavailable — restart the app after updating.',
      });
      return;
    }
    void api
      .getAiCapabilityStatus({ probeFunctionCalling: false })
      .then((status) => {
        setAgentStatus(agentProviderStatusFromCapabilities(status));
        setTtsAvailable(Boolean(status.tts?.enabled && status.tts.available));
        setVoiceAvailable(Boolean(status.voiceRealtime?.enabled && status.voiceRealtime.available));
      })
      .catch(() => {
        setAgentStatus({
          provider: 'none',
          available: false,
          error: 'Could not load assistant status.',
        });
      });
    void api.getSettings().then((s) => {
      setAssistantAutoSpeak(s.ai?.assistantAutoSpeak === true);
    });
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus, assistantSettingsKey]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const speakReply = useCallback(async (text: string) => {
    if (!ttsAvailable || typeof api.synthesizeAssistantTts !== 'function') return;
    try {
      const { audioBase64, mimeType } = await api.synthesizeAssistantTts(text);
      const audio = new Audio(`data:${mimeType};base64,${audioBase64}`);
      await audio.play();
    } catch {
      // TTS optional
    }
  }, [ttsAvailable]);

  const handleGenerationComplete = useCallback(
    (media: AssistantGeneratedMedia, jobId: string) => {
      if (media.type === 'image') {
        setSessionState((prev) => ({
          ...prev,
          lastGeneratedImage: { jobId, url: media.url, prompt: media.prompt },
        }));
      }
    },
    [],
  );

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setError(null);
    const nextMessages: DisplayMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
    requestAnimationFrame(resizeInput);
    setBusy(true);

    try {
      if (typeof api.runAssistantChat !== 'function') {
        throw new Error('Assistant API unavailable — restart the app after updating.');
      }
      const ctx = getAssistantContext?.();
      const response = await api.runAssistantChat({
        messages: nextMessages,
        scopeLocationIds: ctx ? scopeLocationIdsFromContext(ctx) : undefined,
        context: ctx,
        sessionState,
      });
      const assistantMsg: DisplayMessage = {
        role: 'assistant',
        content: response.reply,
        generatedMedia: response.generatedMedia,
        blocks: ensurePendingGenerationBlocks(response),
      };
      setMessages([...nextMessages, assistantMsg]);
      if (response.sessionState) setSessionState(response.sessionState);
      if (assistantAutoSpeak && response.reply.trim()) {
        void speakReply(response.reply);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmPendingAction = async (actionId: string) => {
    if (!actionId || confirmBusy || busy) return;

    setConfirmBusy(true);
    setError(null);
    try {
      if (typeof api.confirmAssistantAction !== 'function') {
        throw new Error('Assistant API unavailable — restart the app after updating.');
      }
      const result = await api.confirmAssistantAction({ actionId });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: result.reply },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  const dismissPendingInMessage = (messageIndex: number) => {
    setMessages((prev) =>
      prev.map((msg, i) =>
        i === messageIndex && msg.blocks
          ? {
              ...msg,
              blocks: msg.blocks.filter((b) => b.type !== 'pending_action'),
            }
          : msg,
      ),
    );
  };

  const startNewChat = () => {
    if (busy || confirmBusy || voice.active) return;
    voice.stop();
    setMessages([]);
    setSessionState(undefined);
    setError(null);
    setInput('');
  };

  const canStartNewChat = messages.length > 0 || sessionState != null;

  const agentChatReady =
    Boolean(agentStatus?.llmAvailable ?? agentStatus?.available) &&
    (agentStatus?.provider === 'remote' || agentStatus?.provider === 'embedded');

  const localSearchReady = agentStatus?.localSearchAvailable !== false;

  const disabled = !supportsLibraryAssistant() || (!localSearchReady && !agentChatReady) || busy;

  const composerDisabled = disabled || voice.active;

  const voicePhaseLabel =
    voice.phase === 'hearing'
      ? 'Hearing you…'
      : voice.phase === 'listening'
        ? 'Ready — speak now'
        : voice.phase === 'speaking'
          ? 'Assistant speaking…'
          : voice.phase === 'thinking'
            ? 'Processing…'
            : voice.phase === 'toolRunning'
              ? 'Running tool…'
              : null;

  const micActive = voice.micLevel > 0.02;

  const startVoiceMode = () => {
    const ctx = getAssistantContext?.();
    void voice.start({
      context: ctx,
      sessionState,
      scopeLocationIds: ctx ? scopeLocationIdsFromContext(ctx) : undefined,
      onToolResult: (result) => {
        setMessages((prev) => [
          ...prev,
          {
            role: 'assistant',
            content: result.reply,
            blocks: ensurePendingGenerationBlocks(result),
            generatedMedia: result.generatedMedia,
          },
        ]);
      },
      onSessionState: setSessionState,
      onUserTranscript: (text) => {
        setMessages((prev) => [...prev, { role: 'user', content: text }]);
      },
      onAssistantTranscript: (text) => {
        setMessages((prev) => [...prev, { role: 'assistant', content: text }]);
      },
    });
  };

  const statusLabel =
    agentStatus?.provider === 'none' && localSearchReady
      ? 'Search ready · no chat model'
      : agentStatus?.provider === 'none'
      ? 'Disabled — enable in Settings → AI'
      : agentStatus?.llmAvailable ?? agentStatus?.available
        ? `Ready · ${agentStatus.model ?? 'connected'}`
        : localSearchReady
          ? 'Search ready · model offline'
          : agentStatus?.error ?? 'Agent unavailable';

  if (!supportsLibraryAssistant()) {
    return (
      <div className="assistant-panel">
        {leadingSlot}
        <div className="assistant-shell">
          <div className="assistant-unavailable">
            <AssistantIcon />
            <h2 className="assistant-title">Library Assistant</h2>
            <p className="assistant-subtitle">Library Assistant is available on desktop only.</p>
          </div>
        </div>
      </div>
    );
  }

  const isDrawer = variant === 'drawer';

  return (
    <div className={`assistant-panel${isDrawer ? ' assistant-panel--drawer' : ''}`}>
      {!isDrawer && leadingSlot}
      <div className={`assistant-shell${isDrawer ? ' assistant-shell--drawer' : ''}`}>
        {!isDrawer && (
          <header className="assistant-header">
            <div className="assistant-header-row">
              <div className="assistant-header-main">
                <div className="assistant-header-icon" aria-hidden>
                  <AssistantIcon />
                </div>
                <div className="assistant-header-text">
                  <h2 className="assistant-title">Library Assistant</h2>
                  <p className="assistant-subtitle">
                    Search in plain language. Connect a chat model in Settings for open-ended questions and actions.
                  </p>
                </div>
              </div>
            </div>

            {agentStatus && (
              <div className="assistant-status-row">
                <div
                  className={`assistant-status assistant-status--${agentStatus.available ? 'ok' : 'off'}`}
                  role="status"
                >
                  <span className="assistant-status-dot" aria-hidden />
                  <span className="assistant-status-label">{statusLabel}</span>
                </div>
                {canStartNewChat && (
                  <button
                    type="button"
                    className="button-secondary assistant-new-chat-btn"
                    disabled={busy || confirmBusy}
                    onClick={startNewChat}
                  >
                    New chat
                  </button>
                )}
              </div>
            )}
          </header>
        )}

        {isDrawer && agentStatus && (
          <div className="assistant-status-row assistant-status-row--drawer">
            <div
              className={`assistant-status assistant-status--drawer assistant-status--${agentStatus.available ? 'ok' : 'off'}`}
              role="status"
            >
              <span className="assistant-status-dot" aria-hidden />
              <span className="assistant-status-label">{statusLabel}</span>
            </div>
            {canStartNewChat && (
              <button
                type="button"
                className="button-secondary assistant-new-chat-btn"
                disabled={busy || confirmBusy}
                onClick={startNewChat}
              >
                New chat
              </button>
            )}
          </div>
        )}

        <div className="assistant-body">
          <div className="assistant-transcript" ref={transcriptRef} role="log" aria-live="polite">
            {messages.length === 0 && !busy && (
              <div className="assistant-welcome">
                <div className="assistant-welcome-icon" aria-hidden>
                  <AssistantIcon />
                </div>
                <h3 className="assistant-welcome-title">What are you looking for?</h3>
                <p className="assistant-welcome-hint">
                  Describe photos, people, places, or dates — for example &quot;photos of Mom&quot; or &quot;beach sunset&quot;.
                </p>
                <div className="assistant-examples" role="group" aria-label="Example prompts">
                  {EXAMPLE_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      className="assistant-example-chip"
                      disabled={disabled}
                      onClick={() => void sendMessage(prompt)}
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {messages.map((msg, i) => {
              const pendingBlock = msg.blocks?.find((b) => b.type === 'pending_action');
              const textBlock = msg.blocks?.find((b) => b.type === 'text');
              const displayText =
                textBlock?.type === 'text' ? textBlock.content : msg.content;
              const showPendingGeneration = hasPendingGenerationBlock(msg.blocks);

              return (
              <div
                key={`${msg.role}-${i}`}
                className={`assistant-message assistant-message--${msg.role}`}
              >
                <span className="assistant-message-label">
                  {msg.role === 'user' ? 'You' : 'Assistant'}
                  {msg.role === 'assistant' && ttsAvailable && displayText.trim() ? (
                    <SpeakButton text={displayText} disabled={busy} />
                  ) : null}
                </span>
                <div className={`assistant-bubble assistant-bubble--${msg.role}`}>
                  {msg.role === 'user' ? (
                    <button
                      type="button"
                      className="assistant-bubble-reuse"
                      disabled={busy}
                      title="Reuse this prompt"
                      onClick={() => applyPromptToInput(msg.content)}
                    >
                      {displayText}
                    </button>
                  ) : showPendingGeneration ? null : (
                    displayText
                  )}
                  {!msg.blocks?.length && msg.generatedMedia?.type === 'image' && (
                    <AssistantGeneratedImage
                      media={msg.generatedMedia}
                      onReusePrompt={applyPromptToInput}
                    />
                  )}
                  {!msg.blocks?.length && msg.generatedMedia?.type === 'video' && (
                    <AssistantGeneratedVideo
                      media={msg.generatedMedia}
                      onReusePrompt={applyPromptToInput}
                    />
                  )}
                  {msg.role === 'assistant' && msg.blocks && msg.blocks.length > 0 && (
                    <AssistantMessageBlocks
                      blocks={msg.blocks}
                      people={people}
                      disabled={disabled}
                      onApplyFilters={onApplyFilters}
                      onExportResults={onExportResults}
                      onSendMessage={(text) => void sendMessage(text)}
                      onReusePrompt={applyPromptToInput}
                      onConfirmPending={
                        pendingBlock?.type === 'pending_action'
                          ? () => void confirmPendingAction(pendingBlock.action.id)
                          : undefined
                      }
                      onDismissPending={() => dismissPendingInMessage(i)}
                      onGenerationComplete={handleGenerationComplete}
                      confirmBusy={confirmBusy}
                    />
                  )}
                </div>
              </div>
            );
            })}

            {busy && (
              <div className="assistant-message assistant-message--assistant">
                <span className="assistant-message-label">Assistant</span>
                <div className="assistant-bubble assistant-bubble--assistant assistant-bubble--typing">
                  <TypingIndicator />
                  <span className="assistant-typing-text">Thinking…</span>
                </div>
              </div>
            )}
          </div>
        </div>

        <footer className="assistant-composer">
          {error && (
            <p className="assistant-error" role="alert">
              {error}
            </p>
          )}

          {voiceAvailable && (
            <div className="ai-voice-mode-bar">
              <button
                type="button"
                className={voice.active ? 'button-primary ai-voice-mode-btn--active' : 'button-secondary'}
                disabled={disabled || voice.status === 'connecting'}
                onClick={() => {
                  if (voice.active) {
                    voice.stop();
                  } else {
                    startVoiceMode();
                  }
                }}
              >
                {voice.status === 'connecting'
                  ? 'Connecting voice…'
                  : voice.active
                    ? 'Stop voice mode'
                    : 'Start voice mode'}
              </button>
              {voice.error && <span className="assistant-error">{voice.error}</span>}
              {voice.active && voice.status === 'connected' && (
                <div className="ai-voice-feedback" role="status" aria-live="polite">
                  <div
                    className={`ai-voice-mic-meter${micActive ? ' ai-voice-mic-meter--active' : ''}`}
                    aria-label={micActive ? 'Microphone receiving audio' : 'Microphone idle'}
                  >
                    {Array.from({ length: 5 }, (_, i) => {
                      const threshold = (i + 1) / 6;
                      const active = voice.micLevel >= threshold;
                      return (
                        <span
                          key={i}
                          className={`ai-voice-mic-bar${active ? ' ai-voice-mic-bar--active' : ''}`}
                          style={{ transform: active ? `scaleY(${0.35 + voice.micLevel * 0.65})` : undefined }}
                        />
                      );
                    })}
                  </div>
                  {voicePhaseLabel && (
                    <span className={`ai-voice-phase ai-voice-phase--${voice.phase}`}>
                      {voicePhaseLabel}
                    </span>
                  )}
                  {voice.liveUserTranscript && (
                    <span className="ai-voice-live-transcript">“{voice.liveUserTranscript}”</span>
                  )}
                </div>
              )}
            </div>
          )}

          <RecentPromptsCollapsible
            prompts={recentPrompts}
            disabled={composerDisabled}
            onSelect={applyPromptToInput}
          />

          <form
            className="assistant-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
          >
            <div className="assistant-input-wrap">
              <textarea
                ref={inputRef}
                rows={1}
                className="assistant-input"
                value={input}
                placeholder={
                  voice.active
                    ? 'Voice mode active — speak or stop voice to type'
                    : agentStatus?.provider === 'none'
                      ? 'Enable assistant in Settings → AI'
                      : 'Ask about your photos…'
                }
                disabled={composerDisabled}
                onChange={(e) => {
                  setInput(e.target.value);
                  resizeInput();
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    if (!composerDisabled && input.trim()) {
                      void sendMessage(input);
                    }
                  }
                }}
                aria-label="Message to Library Assistant"
              />
            </div>
            <button
              type="submit"
              className="button-primary assistant-send-btn"
              disabled={composerDisabled || !input.trim()}
              aria-label="Send message"
            >
              <SendIcon />
              <span className="assistant-send-label">Send</span>
            </button>
          </form>
        </footer>
      </div>
    </div>
  );
}
