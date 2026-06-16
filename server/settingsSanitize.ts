import type { Settings } from '../src/shared/types';

/** Strip secrets from settings before sending to the renderer (HTTP or IPC). */
export function sanitizeSettingsForClient(settings: Settings): Settings {
  if (!settings.ai) return settings;

  const { remoteLlmApiKey, openAiApiKey, ...aiRest } = settings.ai;
  const hasRemoteLlmApiKey = Boolean(remoteLlmApiKey?.trim() || openAiApiKey?.trim());

  return {
    ...settings,
    ai: {
      ...aiRest,
      hasRemoteLlmApiKey,
      remoteLlmApiKey: undefined,
      openAiApiKey: undefined,
    },
  };
}
