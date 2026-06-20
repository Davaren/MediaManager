import type { Settings } from '../src/shared/types';
import type { AiProviderConnection } from '../src/shared/aiProviders';

function hasApiKey(conn: AiProviderConnection | undefined): boolean {
  return Boolean(conn?.apiKey?.trim());
}

/** Strip secrets from settings before sending to the renderer (HTTP or IPC). */
export function sanitizeSettingsForClient(settings: Settings): Settings {
  if (!settings.ai) return settings;

  const { remoteLlmApiKey, openAiApiKey, captioning, aiModalityProviders, ...aiRest } = settings.ai;

  let hasNestedKey = false;
  const scrubConn = (conn: AiProviderConnection | undefined): AiProviderConnection | undefined => {
    if (!conn) return conn;
    if (hasApiKey(conn)) hasNestedKey = true;
    const { apiKey, ...rest } = conn;
    return rest;
  };

  const scrubbedCaptioning = captioning
    ? {
        ...captioning,
        provider: scrubConn(captioning.provider) ?? captioning.provider,
      }
    : captioning;

  const scrubbedModalities = aiModalityProviders
    ? Object.fromEntries(
        Object.entries(aiModalityProviders).map(([key, value]) => [
          key,
          value ? { provider: scrubConn(value.provider) ?? value.provider } : value,
        ]),
      )
    : aiModalityProviders;

  const hasRemoteLlmApiKey = Boolean(
    remoteLlmApiKey?.trim() || openAiApiKey?.trim() || hasNestedKey,
  );

  return {
    ...settings,
    ai: {
      ...aiRest,
      captioning: scrubbedCaptioning,
      aiModalityProviders: scrubbedModalities,
      hasRemoteLlmApiKey,
      remoteLlmApiKey: undefined,
      openAiApiKey: undefined,
    },
  };
}
