const CONVERSATIONAL =
  /\b(why|how come|what if|can you explain|could you explain|tell me why|do you think|what do you think)\b/i;

const COMPOUND_ACTION = /\b(and then|and also)\b[\s\S]{0,40}\b(organize|duplicate|analy[sz]e|scan|generate)\b/i;

export function isConversationalQuestion(message: string): boolean {
  const text = message.trim();
  if (!text) return false;
  if (CONVERSATIONAL.test(text)) return true;
  if (text.endsWith('?') && !/\b(how many|what is in|what's in)\b/i.test(text)) return true;
  return false;
}

export function isCompoundToolIntent(message: string): boolean {
  const text = message.trim().toLowerCase();
  if (!/\band\b/i.test(text)) return false;
  if (COMPOUND_ACTION.test(message)) return true;

  const actionHits = [
    /\borganize\b/.test(text),
    /\b(duplicates?|dedupe|dedup)\b/.test(text),
    /\banaly[sz]e\b/.test(text),
    /\b(scan for duplicates|duplicate scan)\b/.test(text),
    /\bgenerat/.test(text),
  ].filter(Boolean).length;
  return actionHits >= 2;
}
