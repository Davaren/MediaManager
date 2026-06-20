import { buildSummarySystemSection } from '../../../src/shared/assistantHistory';
import type {
  AiSettings,
  AssistantVoiceSessionRequest,
  XaiVoiceSessionConfig,
} from '../../../src/shared/types';
import { voiceToolOutputFromResponse } from '../../../src/shared/voiceToolOutput';
import { buildAssistantLlmPrompt } from './agentTools/prompt';
import type { LibraryAssistantDeps } from './agentTools/execute';
import { buildVoiceToolSchemas } from './agentTools/registry';

const PCM_RATE = 24000;

export function buildVoiceSessionConfig(
  ai: AiSettings,
  deps: LibraryAssistantDeps,
  request: AssistantVoiceSessionRequest,
): XaiVoiceSessionConfig {
  const people = deps.listPeople();
  const locations = deps.getLocations();
  const instructions =
    buildAssistantLlmPrompt(ai, people, locations, request.context, request.sessionState) +
    buildSummarySystemSection(request.sessionState?.conversationSummary);
  const tools = buildVoiceToolSchemas(ai);
  const voice = ai.xaiTtsVoiceId?.trim() || 'eve';
  return {
    instructions,
    tools,
    voice,
    turn_detection: { type: 'server_vad' },
    audio: {
      input: {
        format: { type: 'audio/pcm', rate: PCM_RATE },
        transcription: { model: 'grok-transcribe' },
      },
      output: { format: { type: 'audio/pcm', rate: PCM_RATE } },
    },
  };
}

export { voiceToolOutputFromResponse };
