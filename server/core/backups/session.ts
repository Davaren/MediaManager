import * as fs from 'fs';
import type { BackupSession } from './types';
import { backupCacheDir, rmIfExists } from '../artifacts/paths';
import { clearPhoneBackupRepository } from './repositories/store';

const sessions = new Map<string, BackupSession>();

export function getBackupSession(locationId: string): BackupSession | undefined {
  return sessions.get(locationId);
}

export function setBackupSession(locationId: string, session: BackupSession): void {
  sessions.set(locationId, session);
}

export function clearBackupSession(locationId: string): void {
  clearPhoneBackupRepository(locationId);
  sessions.delete(locationId);
  rmIfExists(backupCacheDir(locationId));
}

export { backupCacheDir };

export function ensureBackupCacheDir(locationId: string): string {
  const dir = backupCacheDir(locationId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
