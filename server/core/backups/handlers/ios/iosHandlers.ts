import * as fs from 'fs';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import type { IosKeybagSession } from '../../types';
import { decryptIosFileToCache } from '../../ios/decrypt';
import type { BackupHandler, BackupHandlerId } from '../types';
import {
  readIosCalendar,
  readIosChats,
  readIosContacts,
  readIosMail,
  readIosMessages,
  readIosNotes,
  iosAvailableCategories,
} from '../phone/ios/index';
import { resolveIosPhoneDbPath } from './resolvePhoneDb';
import { scanIosBackupWithAdapter } from './scanIos';
import type { DetectedLocation, BackupSession } from '../../types';
import { ensureBackupCacheDir } from '../../session';
import { resolveIosBackupRootLenient } from '../../ios/resolveRoot';
import { readIosBackupMeta } from '../../detect';
import {
  initIosSession as initIosSessionBase,
  tryUnlockIosBackup as tryUnlockIosBackupBase,
} from '../../ios/manifest';
import {
  discoverBrowserHistoryDbs,
} from '../../phone/browserHistory/discovery';
import { readBrowserHistoryFromDb } from '../../phone/browserHistory/readers';

function iosHandlerId(manifestFormat: 'db' | 'mbdb'): BackupHandlerId {
  return manifestFormat === 'mbdb' ? 'ios-manifest-mbdb' : 'ios-manifest-db';
}

function withHandlerId(session: IosKeybagSession): IosKeybagSession {
  return {
    ...session,
    handlerId: iosHandlerId(session.manifestFormat),
  };
}

function createIosHandler(manifestFormat: 'db' | 'mbdb'): BackupHandler {
  const id = iosHandlerId(manifestFormat);

  return {
    id,
    kind: 'ios-backup',

    detect(inputPath: string): DetectedLocation | null {
      const iosRoot = resolveIosBackupRootLenient(inputPath);
      if (!iosRoot || iosRoot.manifestFormat !== manifestFormat) return null;
      const meta = readIosBackupMeta(iosRoot.path);
      return {
        kind: 'ios-backup',
        handlerId: id,
        path: iosRoot.path,
        encrypted: meta.encrypted ?? false,
        deviceName: meta.deviceName,
        productVersion: meta.productVersion,
        lastBackupDate: meta.lastBackupDate,
        label: meta.label,
      };
    },

    initSession(path: string, locationId: string): Promise<BackupSession> {
      return Promise.resolve(withHandlerId(initIosSessionBase(path, locationId)));
    },

    async unlockSession(path: string, locationId: string, password: string): Promise<BackupSession> {
      return withHandlerId(tryUnlockIosBackupBase(path, locationId, password));
    },

    async ensureSession(location: ManagedLocation): Promise<BackupSession> {
      const session = initIosSessionBase(location.path, location.id);
      ensureBackupCacheDir(location.id);
      return withHandlerId(session);
    },

    scan(location, index, onProgress, options) {
      return scanIosBackupWithAdapter(location, index, onProgress, options);
    },

    async resolvePhotoPath(photo, location, session) {
      const iosSession = session as IosKeybagSession;
      if (!photo.backupRef) return photo.path;
      if (!iosSession.encrypted) {
        if (fs.existsSync(photo.path)) return photo.path;
      }
      return decryptIosFileToCache(iosSession, location.id, photo);
    },

    resolvePhoneDb(location, key) {
      return resolveIosPhoneDbPath(location, key);
    },

    availablePhoneCategories(resolvedPaths, manifestKeys) {
      return iosAvailableCategories(resolvedPaths, manifestKeys);
    },

    readChats: readIosChats,
    readMessages: readIosMessages,
    readContacts: readIosContacts,
    readCalendar: readIosCalendar,
    readNotes: readIosNotes,
    readMail: readIosMail,

    discoverBrowserHistoryDbs(location) {
      return discoverBrowserHistoryDbs(location);
    },

    readBrowserHistory(dbPath, relativePath, search) {
      return readBrowserHistoryFromDb(dbPath, relativePath, search);
    },
  };
}

export const iosManifestDbHandler = createIosHandler('db');
export const iosManifestMbdbHandler = createIosHandler('mbdb');
