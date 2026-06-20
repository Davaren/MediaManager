import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { ScanProgress } from '../../../../src/shared/types';
import type { ScanLocationOptions } from '../../../scanner';
import type { BackupSession, DetectedLocation } from '../../types';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import { getBackupSession, ensureBackupCacheDir } from '../../session';
import type { BackupHandler, PhoneDbPaths } from '../types';

/**
 * iCloud backup handler (local cache only).
 * Native iCloud download requires Apple ID auth and legal review — see DESIGN.md.
 * Detects a pre-downloaded iCloud backup cache folder with Manifest.db.
 */
export interface IcloudBackupSession {
  type: 'icloud';
  handlerId: 'icloud-backup';
  cacheRoot: string;
}

function isIcloudCacheFolder(resolved: string): boolean {
  try {
    if (!fs.statSync(resolved).isDirectory()) return false;
  } catch {
    return false;
  }
  const manifestDb = path.join(resolved, 'Manifest.db');
  const icloudMarker = path.join(resolved, '.icloud-backup');
  return fs.existsSync(manifestDb) && fs.existsSync(icloudMarker);
}

export const icloudBackupHandler: BackupHandler = {
  id: 'icloud-backup',
  kind: 'icloud-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    if (!isIcloudCacheFolder(resolved)) return null;
    const { label, autoLabel } = computeBackupLocationLabels({
      kind: 'icloud-backup',
      path: resolved,
    });
    return {
      kind: 'icloud-backup',
      handlerId: 'icloud-backup',
      path: resolved,
      encrypted: true,
      label: label || 'iCloud backup (local cache)',
      autoLabel,
    };
  },

  async initSession(cacheRoot, locationId): Promise<IcloudBackupSession> {
    ensureBackupCacheDir(locationId);
    return { type: 'icloud', handlerId: 'icloud-backup', cacheRoot };
  },

  async unlockSession(cacheRoot, locationId, _password): Promise<IcloudBackupSession> {
    return this.initSession(cacheRoot, locationId);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as IcloudBackupSession | undefined;
    if (existing) return existing;
    return { type: 'icloud', handlerId: 'icloud-backup', cacheRoot: location.path };
  },

  async scan(
    _location: ManagedLocation,
    _index: PhotoIndex,
    onProgress: (p: ScanProgress) => void,
    _options?: ScanLocationOptions,
  ): Promise<void> {
    onProgress({
      phase: 'scanning',
      processed: 0,
      found: 0,
      currentFolder: 'iCloud backup cache',
    });
    onProgress({ phase: 'done', processed: 0, found: 0 });
  },

  async resolvePhotoPath(photo: PhotoRecord): Promise<string> {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('iCloud backup media not found locally');
  },

  resolvePhoneDb(_location, _key) {
    return Promise.resolve(null);
  },

  availablePhoneCategories(_paths: PhoneDbPaths): PhoneCategory[] {
    return [];
  },

  readChats(): PhoneChatSummary[] {
    return [];
  },
  readMessages(_dbPath: string, _query: PhoneMessagesQuery): PhoneMessagesResult {
    return { messages: [], hasMore: false };
  },
  readContacts(_dbPath: string): PhoneContact[] {
    return [];
  },
  readCalendar() {
    return [];
  },
  readNotes(_dbPath: string): PhoneNote[] {
    return [];
  },
  readMail(_dbPath: string): PhoneEmail[] {
    return [];
  },
  discoverBrowserHistoryDbs() {
    return Promise.resolve([]);
  },
  readBrowserHistory() {
    return [];
  },
  readCallHistory() {
    return [];
  },
  readVoicemail() {
    return [];
  },
};
