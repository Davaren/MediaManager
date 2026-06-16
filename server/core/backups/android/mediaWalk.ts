import * as fs from 'fs';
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

const BROWSER_HISTORY_PATTERNS = [
  /[/\\]history$/i,
  /history\.db$/i,
  /browser2?\.db$/i,
  /chrome.*[/\\]default[/\\]history$/i,
  /samsungbrowser.*history/i,
  /firefox.*browser\.db$/i,
  /org\.mozilla.*browser\.db$/i,
  /com\.android\.browser/i,
];

export function isAndroidBrowserHistoryPath(entryPath: string): boolean {
  const n = entryPath.replace(/\\/g, '/').toLowerCase();
  if (n.includes('favicon') || n.includes('web data') || n.includes('cookies')) return false;
  return BROWSER_HISTORY_PATTERNS.some((p) => p.test(n));
}

export function findAllAndroidBrowserHistoryDbs(
  extractDir: string,
): { dbPath: string; relativePath: string }[] {
  const dbDir = path.join(extractDir, 'phone-db');
  if (!fs.existsSync(dbDir)) return [];

  const found: { dbPath: string; relativePath: string }[] = [];
  const seen = new Set<string>();

  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(dbDir, full).replace(/\\/g, '/');
        if (!isAndroidBrowserHistoryPath(rel)) continue;
        if (seen.has(full)) continue;
        seen.add(full);
        found.push({ dbPath: full, relativePath: rel });
      }
    }
  };

  walk(dbDir);
  return found;
}

export function shouldExtractPhoneDbEntry(entryPath: string): boolean {
  const normalized = entryPath.replace(/\\/g, '/').toLowerCase();
  if (!normalized.endsWith('.db') && !normalized.includes('bugle_db') && !normalized.endsWith('/history')) {
    return false;
  }
  if (isAndroidBrowserHistoryPath(normalized)) return true;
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
