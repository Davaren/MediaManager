import type { AssistantChatResponse, VoiceToolWebSocketOutput } from './types';

export function voiceToolOutputFromResponse(response: AssistantChatResponse): VoiceToolWebSocketOutput {
  const out: VoiceToolWebSocketOutput = {
    reply: response.reply,
    toolUsed: response.toolUsed,
  };
  if (response.resultCount != null) out.resultCount = response.resultCount;
  if (response.pendingAction) out.pendingAction = response.pendingAction;
  return out;
}
