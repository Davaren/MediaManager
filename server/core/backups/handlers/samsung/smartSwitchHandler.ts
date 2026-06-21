import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import type { BackupSession, DetectedLocation, AndroidAbSession } from '../../types';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import { getBackupSession, ensureBackupCacheDir } from '../../session';
import type { BackupHandler } from '../types';
import { findAndroidPhoneDb, scanAndroidBackup } from '../../android/scanAndroidBackup';

/** Samsung Smart Switch export — locates Android SQLite DBs in user export folders. */

const SMART_SWITCH_MARKERS = [
  'smart switch',
  'smartswitch',
  'samsung smart switch',
  'ssbackup',
  '.ssbk',
  'samsung_backup',
];

function isSmartSwitchExport(resolved: string): boolean {
  try {
    if (!fs.statSync(resolved).isDirectory()) return false;
  } catch {
    return false;
  }
  const lowerPath = resolved.toLowerCase();
  if (SMART_SWITCH_MARKERS.some((m) => lowerPath.includes(m))) return true;

  let entries: string[];
  try {
    entries = fs.readdirSync(resolved);
  } catch {
    return false;
  }
  if (entries.some((e) => e.toLowerCase().endsWith('.ssbk'))) return true;
  if (entries.some((e) => /smart.?switch/i.test(e))) return true;

  return findAndroidPhoneDb(resolved, 'contacts') !== null;
}

export const samsungSmartSwitchHandler: BackupHandler = {
  id: 'samsung-smart-switch',
  kind: 'smart-switch-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    if (!isSmartSwitchExport(resolved)) return null;
    const { label, autoLabel } = computeBackupLocationLabels({
      kind: 'smart-switch-backup',
      path: resolved,
    });
    return {
      kind: 'smart-switch-backup',
      handlerId: 'samsung-smart-switch',
      path: resolved,
      encrypted: false,
      label: label || 'Samsung Smart Switch',
      autoLabel,
    };
  },

  async initSession(exportRoot, locationId): Promise<BackupSession> {
    ensureBackupCacheDir(locationId);
    return {
      type: 'android',
      handlerId: 'samsung-smart-switch',
      abPath: exportRoot,
      encrypted: false,
      extractDir: exportRoot,
      folderRoot: exportRoot,
    };
  },

  async unlockSession(exportRoot, locationId): Promise<BackupSession> {
    return this.initSession(exportRoot, locationId);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as AndroidAbSession | undefined;
    if (existing) return existing;
    return this.initSession(location.path, location.id);
  },

  scan(location, index, onProgress, options) {
    return scanAndroidBackup(location, index, onProgress, options);
  },

  async resolvePhotoPath(photo, _location, _session) {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('Smart Switch media file not found');
  },
};
