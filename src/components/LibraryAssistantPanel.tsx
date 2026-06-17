import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { supportsLibraryAssistant } from '../platform';
import type {
  AgentProviderStatus,
  AssistantChatMessage,
  AssistantChatResponse,
  AssistantScreenContext,
  PhotosQueryOptions,
} from '../shared/types';
import { scopeLocationIdsFromContext } from '../shared/assistantContext';
import '../styles/components/assistant.css';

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
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [agentStatus, setAgentStatus] = useState<AgentProviderStatus | null>(null);
  const [lastResponse, setLastResponse] = useState<AssistantChatResponse | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const transcriptRef = useRef<HTMLDivElement>(null);

  const refreshStatus = useCallback(() => {
    if (!supportsLibraryAssistant()) return;
    if (typeof api.getAgentProviderStatus !== 'function') {
      setAgentStatus({
        provider: 'none',
        available: false,
        error: 'Assistant API unavailable — restart the app after updating.',
      });
      return;
    }
    void api.getAgentProviderStatus().then(setAgentStatus);
  }, []);

  useEffect(() => {
    refreshStatus();
  }, [refreshStatus]);

  useEffect(() => {
    transcriptRef.current?.scrollTo({ top: transcriptRef.current.scrollHeight, behavior: 'smooth' });
  }, [messages, busy]);

  const sendMessage = async (text: string) => {
    const trimmed = text.trim();
    if (!trimmed || busy) return;

    setError(null);
    setLastResponse(null);
    const nextMessages: AssistantChatMessage[] = [...messages, { role: 'user', content: trimmed }];
    setMessages(nextMessages);
    setInput('');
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
      });
      setMessages([...nextMessages, { role: 'assistant', content: response.reply }]);
      setLastResponse(response);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const confirmPendingAction = async () => {
    const pending = lastResponse?.pendingAction;
    if (!pending || confirmBusy || busy) return;

    setConfirmBusy(true);
    setError(null);
    try {
      if (typeof api.confirmAssistantAction !== 'function') {
        throw new Error('Assistant API unavailable — restart the app after updating.');
      }
      const result = await api.confirmAssistantAction({ actionId: pending.id });
      setMessages((prev) => [
        ...prev,
        { role: 'assistant', content: result.reply },
      ]);
      setLastResponse((prev) => (prev ? { ...prev, pendingAction: undefined } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConfirmBusy(false);
    }
  };

  const dismissPendingAction = () => {
    setLastResponse((prev) => (prev ? { ...prev, pendingAction: undefined } : null));
  };

  const disabled =
    !supportsLibraryAssistant() ||
    agentStatus?.provider !== 'remote' ||
    !agentStatus.available ||
    busy;

  const statusLabel =
    agentStatus?.provider === 'none'
      ? 'Disabled — enable in Settings → AI'
      : agentStatus?.available
        ? `Ready · ${agentStatus.model ?? 'connected'}`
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
            <div className="assistant-header-main">
              <div className="assistant-header-icon" aria-hidden>
                <AssistantIcon />
              </div>
              <div className="assistant-header-text">
                <h2 className="assistant-title">Library Assistant</h2>
                <p className="assistant-subtitle">
                  Ask in plain language to search your library. Results open in Browse with filters applied.
                </p>
              </div>
            </div>

            {agentStatus && (
              <div
                className={`assistant-status assistant-status--${agentStatus.available ? 'ok' : 'off'}`}
                role="status"
              >
                <span className="assistant-status-dot" aria-hidden />
                <span className="assistant-status-label">{statusLabel}</span>
              </div>
            )}
          </header>
        )}

        {isDrawer && agentStatus && (
          <div
            className={`assistant-status assistant-status--drawer assistant-status--${agentStatus.available ? 'ok' : 'off'}`}
            role="status"
          >
            <span className="assistant-status-dot" aria-hidden />
            <span className="assistant-status-label">{statusLabel}</span>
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

            {messages.map((msg, i) => (
              <div
                key={`${msg.role}-${i}`}
                className={`assistant-message assistant-message--${msg.role}`}
              >
                <span className="assistant-message-label">
                  {msg.role === 'user' ? 'You' : 'Assistant'}
                </span>
                <div className={`assistant-bubble assistant-bubble--${msg.role}`}>
                  {msg.content}
                </div>
              </div>
            ))}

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

          {(lastResponse?.suggestedFilters || lastResponse?.suggestedSimilar) && onApplyFilters && (
            <div className="assistant-result-card">
              <div className="assistant-result-copy">
                <span className="assistant-result-count">
                  {lastResponse.resultCount ?? 0} match
                  {(lastResponse.resultCount ?? 0) === 1 ? '' : 'es'} found
                </span>
                <span className="assistant-result-hint">Open Browse with these filters applied</span>
              </div>
              <div className="assistant-result-actions">
                <button
                  type="button"
                  className="button-primary assistant-result-btn"
                  onClick={() =>
                    onApplyFilters(
                      lastResponse.suggestedFilters ?? {},
                      lastResponse.resultCount,
                      lastResponse.suggestedSimilar,
                    )
                  }
                >
                  View photos
                </button>
                {onExportResults && (lastResponse.resultCount ?? 0) > 0 ? (
                  <button
                    type="button"
                    className="button-secondary assistant-result-btn"
                    onClick={() => onExportResults(lastResponse)}
                  >
                    Export results
                  </button>
                ) : null}
              </div>
            </div>
          )}

          {lastResponse?.pendingAction && (
            <div className="assistant-pending-card">
              <div className="assistant-pending-copy">
                <span className="assistant-pending-title">{lastResponse.pendingAction.title}</span>
                <span className="assistant-pending-summary">{lastResponse.pendingAction.summary}</span>
              </div>
              <div className="assistant-pending-actions">
                <button
                  type="button"
                  className="button-primary"
                  disabled={confirmBusy || disabled}
                  onClick={() => void confirmPendingAction()}
                >
                  {confirmBusy ? 'Confirming…' : 'Confirm'}
                </button>
                <button
                  type="button"
                  className="button-secondary"
                  disabled={confirmBusy}
                  onClick={dismissPendingAction}
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          <form
            className="assistant-input-row"
            onSubmit={(e) => {
              e.preventDefault();
              void sendMessage(input);
            }}
          >
            <div className="assistant-input-wrap">
              <input
                type="text"
                className="assistant-input"
                value={input}
                placeholder={
                  agentStatus?.provider === 'none'
                    ? 'Enable assistant in Settings → AI'
                    : 'Ask about your photos…'
                }
                disabled={disabled}
                onChange={(e) => setInput(e.target.value)}
                aria-label="Message to Library Assistant"
              />
            </div>
            <button
              type="submit"
              className="button-primary assistant-send-btn"
              disabled={disabled || !input.trim()}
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
