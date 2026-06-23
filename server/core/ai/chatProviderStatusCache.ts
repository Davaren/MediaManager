import type { AiSettings } from '../../../src/shared/types';
import { mergeAiCapabilities } from '../../../src/shared/aiCapabilities';
import { resolveModalityConnection } from './aiModalitySettings';

export interface ChatProviderStatusOptions {
  /** When false, only checks reachability — skips the tool-calling LLM probe. */
  probeFunctionCalling?: boolean;
}

export interface ChatProviderStatusResult {
  provider: 'none' | 'remote' | 'embedded';
  available: boolean;
  localSearchAvailable?: boolean;
  llmAvailable?: boolean;
  model?: string;
  error?: string;
}

const CACHE_TTL_MS = 60_000;

const cache = new Map<string, { at: number; value: ChatProviderStatusResult }>();
const inflight = new Map<string, Promise<ChatProviderStatusResult>>();

function cacheKey(ai: AiSettings, options: ChatProviderStatusOptions): string {
  const conn = resolveModalityConnection(ai, 'chat');
  const caps = mergeAiCapabilities(ai.aiCapabilities);
  return JSON.stringify({
    probeFunctionCalling: options.probeFunctionCalling !== false,
    chatCap: caps.libraryAssistantChat,
    preset: ai.remoteLlmPreset,
    agentModel: ai.remoteLlmAgentModel,
    baseUrl: ai.remoteLlmBaseUrl,
    chatProvider: ai.aiModalityProviders?.chat?.provider,
    connKind: conn.kind,
    connModel: conn.model,
    connBaseUrl: conn.baseUrl,
  });
}

export function getCachedChatProviderStatus(
  ai: AiSettings,
  options: ChatProviderStatusOptions,
): ChatProviderStatusResult | undefined {
  const key = cacheKey(ai, options);
  const hit = cache.get(key);
  if (!hit || Date.now() - hit.at > CACHE_TTL_MS) return undefined;
  return hit.value;
}

export function setCachedChatProviderStatus(
  ai: AiSettings,
  options: ChatProviderStatusOptions,
  value: ChatProviderStatusResult,
): void {
  cache.set(cacheKey(ai, options), { at: Date.now(), value });
}

export function getInflightChatProviderStatus(
  ai: AiSettings,
  options: ChatProviderStatusOptions,
): Promise<ChatProviderStatusResult> | undefined {
  return inflight.get(cacheKey(ai, options));
}

export function setInflightChatProviderStatus(
  ai: AiSettings,
  options: ChatProviderStatusOptions,
  promise: Promise<ChatProviderStatusResult>,
): void {
  inflight.set(cacheKey(ai, options), promise);
}

export function clearInflightChatProviderStatus(
  ai: AiSettings,
  options: ChatProviderStatusOptions,
): void {
  inflight.delete(cacheKey(ai, options));
}
