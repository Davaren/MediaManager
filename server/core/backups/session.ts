import * as fs from 'fs';
import type { BackupSession } from './types';
import { getUserDataDir } from '../paths';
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
  const cacheDir = backupCacheDir(locationId);
  try {
    fs.rmSync(cacheDir, { recursive: true, force: true });
  } catch {
    // ignore
  }
}

export function backupCacheDir(locationId: string): string {
  return `${getUserDataDir()}/backup-cache/${locationId}`;
}

export function ensureBackupCacheDir(locationId: string): string {
  const dir = backupCacheDir(locationId);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}
