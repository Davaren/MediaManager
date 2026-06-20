import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import type { AndroidAbSession } from '../../types';
import type { BackupHandler } from '../types';
import {
  findAndroidPhoneDb,
  prepareAndroidSession,
  scanAndroidBackup,
} from '../../android/scanAndroidBackup';
import {
  readAndroidCalendar,
  readAndroidChats,
  readAndroidContacts,
  readAndroidMail,
  readAndroidMessages,
  readAndroidNotes,
  readAndroidCallHistory,
  readAndroidVoicemail,
  androidAvailableCategories,
} from '../phone/android/index';
import type { DetectedLocation, BackupSession } from '../../types';
import { getBackupSession } from '../../session';
import { readAbHeader } from '../../android/abHeader';
import { isAndroidAbFile } from '../../detect';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import {
  discoverBrowserHistoryDbs,
} from '../../phone/browserHistory/discovery';
import { readBrowserHistoryFromDb } from '../../phone/browserHistory/readers';

function isAbPath(resolved: string): boolean {
  try {
    return fs.statSync(resolved).isFile() && (isAndroidAbFile(resolved) || resolved.toLowerCase().endsWith('.ab'));
  } catch {
    return false;
  }
}

function toDetectedAndroidLocation(abPath: string): DetectedLocation {
  const header = readAbHeader(fs.readFileSync(abPath).subarray(0, 24));
  const { label, autoLabel } = computeBackupLocationLabels({
    kind: 'android-backup',
    path: abPath,
  });
  return {
    kind: 'android-backup',
    handlerId: 'android-ab',
    path: abPath,
    encrypted: header.encryption === 'AES-256',
    label,
    autoLabel,
  };
}

export const androidAbHandler: BackupHandler = {
  id: 'android-ab',
  kind: 'android-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    if (isAbPath(resolved)) {
      return toDetectedAndroidLocation(resolved);
    }

    try {
      if (fs.statSync(resolved).isDirectory()) {
        const abFiles = fs.readdirSync(resolved).filter((f) => f.toLowerCase().endsWith('.ab'));
        if (abFiles.length === 1) {
          const abPath = path.join(resolved, abFiles[0]);
          if (isAndroidAbFile(abPath)) {
            return toDetectedAndroidLocation(abPath);
          }
        }
      }
    } catch {
      return null;
    }

    return null;
  },

  initSession(abPath: string, locationId: string): Promise<BackupSession> {
    return prepareAndroidSession(abPath, locationId);
  },

  async unlockSession(abPath: string, locationId: string, password: string): Promise<BackupSession> {
    return prepareAndroidSession(abPath, locationId, password);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as AndroidAbSession | undefined;
    if (existing) return existing;
    return prepareAndroidSession(location.path, location.id);
  },

  scan(location, index, onProgress, options) {
    return scanAndroidBackup(location, index, onProgress, options);
  },

  async resolvePhotoPath(photo, _location, _session) {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('Android backup media file not found in cache');
  },

  resolvePhoneDb(location, key) {
    const session = getBackupSession(location.id) as AndroidAbSession | undefined;
    if (!session) return Promise.resolve(null);
    return Promise.resolve(findAndroidPhoneDb(session.extractDir, key, session.abVersion));
  },

  availablePhoneCategories(resolvedPaths, _manifestKeys?, indexHasMedia?) {
    return androidAvailableCategories(resolvedPaths, indexHasMedia);
  },

  readChats: readAndroidChats,
  readMessages: readAndroidMessages,
  readContacts: readAndroidContacts,
  readCalendar: readAndroidCalendar,
  readNotes: readAndroidNotes,
  readMail: readAndroidMail,
  readCallHistory: readAndroidCallHistory,
  readVoicemail: readAndroidVoicemail,

  discoverBrowserHistoryDbs(location) {
    return discoverBrowserHistoryDbs(location);
  },

  readBrowserHistory(dbPath, relativePath, search) {
    return readBrowserHistoryFromDb(dbPath, relativePath, search);
  },
};

export { prepareAndroidSession, findAndroidPhoneDb };
