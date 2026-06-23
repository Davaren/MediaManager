import type { AgentProviderStatus, AiCapabilityStatus } from './types';

/** Map capability status to the assistant panel provider badge (no extra LLM probe). */
export function agentProviderStatusFromCapabilities(
  status: AiCapabilityStatus,
): AgentProviderStatus {
  const localSearchAvailable =
    status.libraryAssistantSearch?.enabled !== false &&
    status.libraryAssistantSearch?.available !== false;
  const chat = status.libraryAssistantChat;
  const chatEnabled = chat?.enabled === true;
  const llmAvailable = chatEnabled && chat?.available === true;
  const provider =
    chat?.provider === 'embedded'
      ? 'embedded'
      : chat?.provider === 'none' || !chatEnabled
        ? 'none'
        : 'remote';

  return {
    provider,
    available: Boolean(localSearchAvailable || llmAvailable),
    localSearchAvailable,
    llmAvailable,
    model: chat?.model,
    error: chat?.error,
  };
}
