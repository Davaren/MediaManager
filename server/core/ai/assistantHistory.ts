import type { AiSettings } from '../../../src/shared/types';
import {
  buildConversationSummaryPrompt,
  type HistoryCompactionPlan,
} from '../../../src/shared/assistantHistory';
import { completeChatText } from './providers/registry';

const SUMMARY_SYSTEM_PROMPT =
  'You compress library assistant chat history into a concise continuity summary. Output plain text only.';

export async function summarizeConversationHistory(
  plan: HistoryCompactionPlan,
  settings: AiSettings,
): Promise<string | null> {
  if (plan.toSummarize.length === 0) return plan.priorSummary ?? null;

  const userPrompt = buildConversationSummaryPrompt(plan.priorSummary, plan.toSummarize);
  const summary = await completeChatText(
    [
      { role: 'system', content: SUMMARY_SYSTEM_PROMPT },
      { role: 'user', content: userPrompt },
    ],
    settings,
  );

  return summary?.trim() || null;
}
