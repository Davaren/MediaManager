import * as fs from 'fs';
import * as path from 'path';
import type { BackupMediaSource } from '../../../../src/shared/types';
import { isBackupMediaExtension, isBackupMusicPath } from '../mediaPaths';
import {
  androidPhoneDbCategoryFromPath,
  isAndroidBrowserHistoryPath,
  shouldExtractAndroidPhoneDbEntry,
} from '../phone/dbPaths';

const MESSAGE_PATH_PATTERNS = [
  /[/\\]mms[/\\]/i,
  /[/\\]attachments[/\\]/i,
  /com\.android\.providers\.telephony/i,
  /com\.google\.android\.apps\.messaging/i,
  /com\.samsung\.android\.messaging/i,
];

export { isAndroidBrowserHistoryPath };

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
  return shouldExtractAndroidPhoneDbEntry(entryPath);
}

export function phoneDbCategoryFromPath(entryPath: string): string | null {
  return androidPhoneDbCategoryFromPath(entryPath);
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
