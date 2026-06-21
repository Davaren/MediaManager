import * as fs from 'fs';
import * as path from 'path';
import { Keybag } from './keybag';
import type { IosKeybagSession } from '../types';
import { ensureBackupCacheDir } from '../session';
import { resolveIosBackupRoot } from './resolveRoot';
import { readPlistFile, tryParsePlistBytes } from './plistUtil';
import {
  openReadonlyDatabase,
  openReadonlyDatabaseFromBuffer,
  type ReadonlyDb,
} from '../../sqlite/readonlyDb';

export interface IosManifestInfo {
  encrypted: boolean;
  deviceName?: string;
  productVersion?: string;
  keybag: Keybag | null;
  manifestDb: ReadonlyDb;
}

function parsePlist(filePath: string): Record<string, unknown> {
  return readPlistFile(filePath);
}

function openManifestDb(dbPath: string): ReadonlyDb {
  return openReadonlyDatabase(dbPath);
}

function openManifestDbFromBuffer(buf: Buffer): ReadonlyDb {
  return openReadonlyDatabaseFromBuffer(buf);
}

export function resolveIosBlobPath(backupRoot: string, fileID: string): string | null {
  const mddata = path.join(backupRoot, `${fileID}.mddata`);
  if (fs.existsSync(mddata)) return mddata;
  const nested = path.join(backupRoot, fileID.substring(0, 2), fileID);
  if (fs.existsSync(nested)) return nested;
  const flat = path.join(backupRoot, fileID);
  if (fs.existsSync(flat)) return flat;
  return null;
}

export function loadIosManifest(
  backupRoot: string,
  keybag: Keybag | null,
): IosManifestInfo {
  const manifestPlist = parsePlist(path.join(backupRoot, 'Manifest.plist'));
  const encrypted = manifestPlist.IsEncrypted === true;

  let manifestDb: ReadonlyDb;
  const manifestDbPath = path.join(backupRoot, 'Manifest.db');

  if (encrypted) {
    if (!keybag || !keybag.isUnlocked()) {
      throw new Error('Backup is encrypted. Unlock with password first.');
    }
    const manifestKey = manifestPlist.ManifestKey as Buffer;
    if (!manifestKey || manifestKey.length < 4) {
      throw new Error('Invalid ManifestKey in Manifest.plist');
    }
    const protectionClass = manifestKey.readInt32LE(0);
    const wrappedKey = manifestKey.subarray(4);
    const encryptedDb = fs.readFileSync(manifestDbPath);
    const decrypted = keybag.decryptManifest(encryptedDb, wrappedKey, protectionClass);
    manifestDb = openManifestDbFromBuffer(decrypted);
  } else {
    manifestDb = openManifestDb(manifestDbPath);
  }

  const infoPlist = fs.existsSync(path.join(backupRoot, 'Info.plist'))
    ? (() => {
        try {
          return parsePlist(path.join(backupRoot, 'Info.plist'));
        } catch {
          return {};
        }
      })()
    : {};

  return {
    encrypted,
    deviceName: (infoPlist.DeviceName ?? manifestPlist.DeviceName) as string | undefined,
    productVersion: (infoPlist.ProductVersion ?? manifestPlist.ProductVersion) as string | undefined,
    keybag,
    manifestDb,
  };
}

export function createIosKeybag(backupRoot: string): Keybag | null {
  const manifestPlist = parsePlist(path.join(backupRoot, 'Manifest.plist'));
  if (manifestPlist.IsEncrypted !== true) return null;
  const keybagData = manifestPlist.BackupKeyBag as Buffer;
  if (!keybagData) throw new Error('Encrypted backup missing BackupKeyBag');
  return new Keybag(keybagData);
}

function sessionManifestPaths(backupRoot: string): Pick<
  IosKeybagSession,
  | 'manifestFormat'
  | 'manifestDbPath'
  | 'manifestMbdbPath'
  | 'manifestMdinfoRoot'
  | 'manifestMdbackupRoot'
> {
  const root = resolveIosBackupRoot(backupRoot);
  return {
    manifestFormat: root.manifestFormat,
    manifestDbPath: root.manifestFormat === 'db' ? path.join(root.path, 'Manifest.db') : null,
    manifestMbdbPath: root.manifestFormat === 'mbdb' ? path.join(root.path, 'Manifest.mbdb') : null,
    manifestMdinfoRoot: root.manifestFormat === 'mdinfo' ? root.path : null,
    manifestMdbackupRoot: root.manifestFormat === 'mdbackup' ? root.path : null,
  };
}

export function tryUnlockIosBackup(
  backupRoot: string,
  locationId: string,
  password: string,
): IosKeybagSession {
  const paths = sessionManifestPaths(backupRoot);
  if (paths.manifestFormat === 'mdbackup') {
    return initIosSession(backupRoot, locationId);
  }

  const keybag = createIosKeybag(backupRoot);
  if (!keybag) {
    ensureBackupCacheDir(locationId);
    return {
      type: 'ios',
      backupRoot,
      encrypted: false,
      keybag: null,
      ...paths,
    };
  }
  if (!keybag.unlockWithPassphrase(password)) {
    throw new Error('Incorrect backup password.');
  }
  if (paths.manifestFormat === 'db') {
    const info = loadIosManifest(backupRoot, keybag);
    info.manifestDb.close();
  }

  ensureBackupCacheDir(locationId);
  return {
    type: 'ios',
    backupRoot,
    encrypted: true,
    keybag,
    ...paths,
  };
}

export function initIosSession(backupRoot: string, locationId: string): IosKeybagSession {
  const paths = sessionManifestPaths(backupRoot);
  // Legacy .mdbackup archives predate iOS backup encryption; plist payloads are always plaintext.
  if (paths.manifestFormat === 'mdbackup') {
    ensureBackupCacheDir(locationId);
    return {
      type: 'ios',
      backupRoot,
      encrypted: false,
      keybag: null,
      ...paths,
    };
  }

  const manifestPlist = parsePlist(path.join(backupRoot, 'Manifest.plist'));
  const encrypted = manifestPlist.IsEncrypted === true;
  if (encrypted) {
    return {
      type: 'ios',
      backupRoot,
      encrypted: true,
      keybag: null,
      ...paths,
    };
  }
  ensureBackupCacheDir(locationId);
  return {
    type: 'ios',
    backupRoot,
    encrypted: false,
    keybag: null,
    ...paths,
  };
}

export function getFileEncryptionInfo(fileBlob: Buffer | null): {
  protectionClass: number;
  wrappedKey: Buffer;
} | null {
  if (!fileBlob || fileBlob.length === 0) return null;
  const plist = tryParsePlistBytes(fileBlob);
  if (!plist) return null;
    const encKey = plist.EncryptionKey as Buffer | undefined;
  const protectionClass = plist.ProtectionClass as number | undefined;
  if (!encKey || protectionClass === undefined) return null;
  // Strip 4-byte length prefix if present
  const wrappedKey = encKey.length > 4 && encKey.readUInt32BE(0) === encKey.length - 4
    ? encKey.subarray(4)
    : encKey;
  return { protectionClass, wrappedKey };
}
