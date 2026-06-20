import type { AssistantChatMessage, AssistantSessionState } from './types';

/** User/assistant pairs kept verbatim at the tail of each LLM request. */
export const KEEP_RECENT_MESSAGES = 6;

/** Embedded assistant: last 2 user turns (4 messages). */
export const EMBEDDED_KEEP_RECENT_MESSAGES = 4;

/** How many older unsummarized messages to fold per compaction pass. */
export const SUMMARIZE_BATCH_MESSAGES = 8;

/** Char threshold on the unsummarized prefix (excluding recent tail). */
export const SUMMARIZE_CHAR_THRESHOLD = 6000;

export interface HistoryCompactionPlan {
  recentMessages: AssistantChatMessage[];
  toSummarize: AssistantChatMessage[];
  priorSummary: string | undefined;
  nextSummarizedMessageCount: number;
}

export function estimateHistoryChars(messages: AssistantChatMessage[]): number {
  return messages.reduce((sum, m) => sum + m.content.length, 0);
}

export function planHistoryCompaction(
  messages: AssistantChatMessage[],
  session?: AssistantSessionState,
  options?: { embedded?: boolean },
): HistoryCompactionPlan {
  const summarizedMessageCount = session?.summarizedMessageCount ?? 0;
  const priorSummary = session?.conversationSummary?.trim() || undefined;
  const keepRecent = options?.embedded ? EMBEDDED_KEEP_RECENT_MESSAGES : KEEP_RECENT_MESSAGES;
  const recentMessages = messages.slice(-keepRecent);

  const unsummarized = messages.slice(
    Math.max(0, Math.min(summarizedMessageCount, messages.length)),
  );
  const middle = unsummarized.length > keepRecent
    ? unsummarized.slice(0, -keepRecent)
    : [];

  const shouldCompact =
    middle.length >= SUMMARIZE_BATCH_MESSAGES ||
    estimateHistoryChars(middle) >= SUMMARIZE_CHAR_THRESHOLD;

  if (!shouldCompact || middle.length === 0) {
    return {
      recentMessages,
      toSummarize: [],
      priorSummary,
      nextSummarizedMessageCount: summarizedMessageCount,
    };
  }

  const batchSize = Math.min(SUMMARIZE_BATCH_MESSAGES, middle.length);
  const toSummarize = middle.slice(0, batchSize);

  return {
    recentMessages,
    toSummarize,
    priorSummary,
    nextSummarizedMessageCount: summarizedMessageCount + batchSize,
  };
}

function formatMessagesForSummary(messages: AssistantChatMessage[]): string {
  return messages.map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`).join('\n\n');
}

export function buildConversationSummaryPrompt(
  priorSummary: string | undefined,
  toSummarize: AssistantChatMessage[],
): string {
  const priorBlock = priorSummary
    ? `Existing summary of earlier conversation:\n${priorSummary}\n\n`
    : '';

  return `${priorBlock}Summarize the following library assistant conversation turns for continuity in future turns.

Preserve:
- Active or recent photo searches (people, tags, dates, locations)
- Person names mentioned and whether they were resolved
- Tool outcomes (result counts, filters applied, similar-photo requests)
- Open intents or refinements the user may continue

Rules:
- Plain text only, no markdown
- Be concise (under 400 words)
- Do not invent facts not present in the transcript

New turns to fold into the summary:

${formatMessagesForSummary(toSummarize)}`;
}

export function buildSummarySystemSection(summary: string | undefined): string {
  const trimmed = summary?.trim();
  if (!trimmed) return '';
  return `

Prior conversation summary (older turns):
${trimmed}`;
}
