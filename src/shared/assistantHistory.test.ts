import { describe, expect, it } from 'vitest';
import {
  KEEP_RECENT_MESSAGES,
  SUMMARIZE_BATCH_MESSAGES,
  SUMMARIZE_CHAR_THRESHOLD,
  buildConversationSummaryPrompt,
  buildSummarySystemSection,
  estimateHistoryChars,
  planHistoryCompaction,
} from './assistantHistory';
import type { AssistantChatMessage } from './types';

function msg(role: 'user' | 'assistant', content: string): AssistantChatMessage {
  return { role, content };
}

function makeMessages(count: number): AssistantChatMessage[] {
  const out: AssistantChatMessage[] = [];
  for (let i = 0; i < count; i++) {
    out.push(msg(i % 2 === 0 ? 'user' : 'assistant', `message-${i}`));
  }
  return out;
}

describe('estimateHistoryChars', () => {
  it('sums content lengths', () => {
    expect(estimateHistoryChars([msg('user', 'abc'), msg('assistant', 'de')])).toBe(5);
  });
});

describe('planHistoryCompaction', () => {
  it('keeps all messages as recent when under threshold', () => {
    const messages = makeMessages(4);
    const plan = planHistoryCompaction(messages);
    expect(plan.toSummarize).toEqual([]);
    expect(plan.recentMessages).toEqual(messages);
    expect(plan.nextSummarizedMessageCount).toBe(0);
  });

  it('keeps only the recent tail for LLM context', () => {
    const messages = makeMessages(10);
    const plan = planHistoryCompaction(messages);
    expect(plan.recentMessages).toEqual(messages.slice(-KEEP_RECENT_MESSAGES));
    expect(plan.toSummarize).toEqual([]);
  });

  it('compacts when middle exceeds batch threshold', () => {
    const messages = makeMessages(KEEP_RECENT_MESSAGES + SUMMARIZE_BATCH_MESSAGES);
    const plan = planHistoryCompaction(messages);
    expect(plan.toSummarize).toHaveLength(SUMMARIZE_BATCH_MESSAGES);
    expect(plan.toSummarize[0].content).toBe('message-0');
    expect(plan.nextSummarizedMessageCount).toBe(SUMMARIZE_BATCH_MESSAGES);
    expect(plan.recentMessages).toEqual(messages.slice(-KEEP_RECENT_MESSAGES));
  });

  it('compacts when middle exceeds char threshold', () => {
    const long = 'x'.repeat(SUMMARIZE_CHAR_THRESHOLD);
    const messages: AssistantChatMessage[] = [
      msg('user', long),
      ...makeMessages(KEEP_RECENT_MESSAGES + 1),
    ];
    const plan = planHistoryCompaction(messages);
    expect(plan.toSummarize.length).toBeGreaterThan(0);
  });

  it('respects existing summarizedMessageCount', () => {
    const messages = makeMessages(24);
    const session = {
      conversationSummary: 'Earlier context',
      summarizedMessageCount: 8,
    };
    const plan = planHistoryCompaction(messages, session);
    expect(plan.priorSummary).toBe('Earlier context');
    expect(plan.toSummarize[0]?.content).toBe('message-8');
    expect(plan.nextSummarizedMessageCount).toBe(16);
  });

  it('does not compact when only recent tail remains unsummarized', () => {
    const messages = makeMessages(KEEP_RECENT_MESSAGES);
    const plan = planHistoryCompaction(messages, { summarizedMessageCount: 4 });
    expect(plan.toSummarize).toEqual([]);
    expect(plan.nextSummarizedMessageCount).toBe(4);
  });
});

describe('buildConversationSummaryPrompt', () => {
  it('includes prior summary and new turns', () => {
    const prompt = buildConversationSummaryPrompt('old summary', [msg('user', 'find beach photos')]);
    expect(prompt).toContain('old summary');
    expect(prompt).toContain('find beach photos');
  });
});

describe('buildSummarySystemSection', () => {
  it('returns empty for blank summary', () => {
    expect(buildSummarySystemSection('')).toBe('');
    expect(buildSummarySystemSection(undefined)).toBe('');
  });

  it('formats summary block', () => {
    const section = buildSummarySystemSection('User searched for Sarah.');
    expect(section).toContain('Prior conversation summary');
    expect(section).toContain('User searched for Sarah.');
  });
});
