import type { PhoneDbKey } from '../../../../../src/shared/types';
import type { DbPathPattern } from './types';

/** SQLite DB paths extracted from Android .ab backups for phone browser. */
export const ANDROID_PHONE_DB_PATTERNS: DbPathPattern[] = [
  { regex: /mmssms\.db$/i, category: 'sms' },
  { regex: /telephony\.db$/i, category: 'sms' },
  { regex: /bugle_db$/i, category: 'sms' },
  { regex: /messages\.db$/i, category: 'sms' },
  { regex: /contacts2?\.db$/i, category: 'contacts' },
  { regex: /calendar\.db$/i, category: 'calendar' },
  { regex: /keep\.db$/i, category: 'notes' },
  { regex: /notes\.db$/i, category: 'notes' },
  { regex: /note\.db$/i, category: 'notes' },
  { regex: /mailstore\.db$/i, category: 'mail' },
  { regex: /emailprovider\.db$/i, category: 'mail' },
  { regex: /EmailProvider\.db$/i, category: 'mail' },
  { regex: /gmailstore\.db$/i, category: 'mail' },
  { regex: /gmail\.db$/i, category: 'mail' },
  { regex: /calllog\.db$/i, category: 'call-history' },
];

export const ANDROID_BROWSER_HISTORY_PATTERNS: RegExp[] = [
  /[/\\]history$/i,
  /history\.db$/i,
  /browser2?\.db$/i,
  /chrome.*[/\\]default[/\\]history$/i,
  /samsungbrowser.*history/i,
  /firefox.*browser\.db$/i,
  /org\.mozilla.*browser\.db$/i,
  /com\.android\.browser/i,
];

export function androidPhoneDbPatternsForCategory(category: PhoneDbKey): RegExp[] {
  if (category === 'browser-history') return ANDROID_BROWSER_HISTORY_PATTERNS;
  return ANDROID_PHONE_DB_PATTERNS.filter((p) => p.category === category).map((p) => p.regex);
}

export function shouldExtractAndroidPhoneDbEntry(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  if (!normalized.endsWith('.db') && !normalized.includes('bugle_db') && !normalized.endsWith('/history')) {
    return false;
  }
  if (isAndroidBrowserHistoryPath(entryPath)) return true;
  return ANDROID_PHONE_DB_PATTERNS.some((p) => p.regex.test(normalized));
}

export function isAndroidBrowserHistoryPath(entryPath: string): boolean {
  const n = entryPath.replace(/\\/g, '/').toLowerCase();
  if (n.includes('favicon') || n.includes('web data') || n.includes('cookies')) return false;
  return ANDROID_BROWSER_HISTORY_PATTERNS.some((p) => p.test(n));
}

export function androidPhoneDbCategoryFromPath(entryPath: string): Exclude<PhoneDbKey, 'browser-history'> | null {
  const n = entryPath.replace(/\\/g, '/').toLowerCase();
  if (/mmssms|telephony|bugle_db|messages\.db/.test(n)) return 'sms';
  if (/contacts/.test(n)) return 'contacts';
  if (/calendar/.test(n)) return 'calendar';
  if (/keep|notes|note\.db/.test(n)) return 'notes';
  if (/mail|email|gmail/.test(n)) return 'mail';
  if (/calllog/.test(n)) return 'call-history';
  return null;
}
