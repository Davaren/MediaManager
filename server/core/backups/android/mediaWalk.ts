import * as path from 'path';
import type { BackupMediaSource } from '../../../../src/shared/types';
import { isBackupMediaExtension, isBackupMusicPath } from '../mediaPaths';

const MESSAGE_PATH_PATTERNS = [
  /[/\\]mms[/\\]/i,
  /[/\\]attachments[/\\]/i,
  /com\.android\.providers\.telephony/i,
  /com\.google\.android\.apps\.messaging/i,
  /com\.samsung\.android\.messaging/i,
];

/** SQLite DB paths extracted from Android .ab backups for phone browser. */
const PHONE_DB_PATTERNS = [
  /mmssms\.db$/i,
  /telephony\.db$/i,
  /contacts2?\.db$/i,
  /calendar\.db$/i,
  /mailstore\.db$/i,
  /EmailProvider\.db$/i,
  /emailprovider\.db$/i,
  /gmailstore\.db$/i,
  /gmail\.db$/i,
  /keep\.db$/i,
  /notes\.db$/i,
  /Note\.db$/i,
  /bugle_db$/i,
  /messages\.db$/i,
];

export function shouldExtractPhoneDbEntry(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  if (!normalized.endsWith('.db') && !normalized.includes('bugle_db')) return false;
  return PHONE_DB_PATTERNS.some((p) => p.test(normalized));
}

export function phoneDbCategoryFromPath(entryPath: string): string | null {
  const n = entryPath.replace(/\\/g, '/').toLowerCase();
  if (/mmssms|telephony|bugle_db|messages\.db/.test(n)) return 'sms';
  if (/contacts/.test(n)) return 'contacts';
  if (/calendar/.test(n)) return 'calendar';
  if (/keep|notes|note\.db/.test(n)) return 'notes';
  if (/mail|email|gmail/.test(n)) return 'mail';
  return null;
}

export function isMediaExtension(ext: string): boolean {
  return isBackupMediaExtension(ext);
}

export function classifyAndroidPath(filePath: string): BackupMediaSource {
  const normalized = filePath.replace(/\\/g, '/');
  for (const pattern of MESSAGE_PATH_PATTERNS) {
    if (pattern.test(normalized)) return 'messages';
  }
  if (isBackupMusicPath(filePath)) return 'music';
  if (/[/\\]dcim[/\\]/i.test(normalized) || /[/\\]camera[/\\]/i.test(normalized)) {
    return 'camera';
  }
  return 'camera';
}

export function shouldExtractTarEntry(entryPath: string): boolean {
  const ext = path.extname(entryPath).toLowerCase();
  if (!isMediaExtension(ext)) return false;
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  if (normalized.includes('/cache/') || normalized.includes('/.thumbnails/')) return false;
  return true;
}

export function safeExtractPath(entryPath: string): string {
  return entryPath.replace(/^\.?\//, '').replace(/\\/g, '/');
}
