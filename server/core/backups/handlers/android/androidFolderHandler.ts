import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import type { AndroidAbSession } from '../../types';
import type { BackupHandler } from '../types';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import { getBackupSession } from '../../session';
import { ensureBackupCacheDir } from '../../session';
import { isAndroidAbFile } from '../../detect';
import type { DetectedLocation, BackupSession } from '../../types';
import { scanAndroidBackup } from '../../android/scanAndroidBackup';

function isAndroidFolderBackup(resolved: string): boolean {
  try {
    if (!fs.statSync(resolved).isDirectory()) return false;
  } catch {
    return false;
  }
  if (isAndroidAbFile(resolved)) return false;
  const abFiles = fs.readdirSync(resolved).filter((f) => f.toLowerCase().endsWith('.ab'));
  if (abFiles.some((f) => isAndroidAbFile(path.join(resolved, f)))) return false;

  const markers = [
    'phone-db',
    'apps',
    'shared',
    'DCIM',
    'com.android.providers.telephony',
    'bugle_db',
  ];
  const hasMarker = (dir: string, depth = 0): boolean => {
    if (depth > 4) return false;
    let entries: string[];
    try {
      entries = fs.readdirSync(dir);
    } catch {
      return false;
    }
    for (const name of entries) {
      const lower = name.toLowerCase();
      if (markers.some((m) => lower.includes(m.toLowerCase()))) return true;
      const full = path.join(dir, name);
      try {
        if (fs.statSync(full).isDirectory() && hasMarker(full, depth + 1)) return true;
      } catch {
        // skip
      }
    }
    return false;
  };
  return hasMarker(resolved);
}

function toDetectedAndroidFolder(resolved: string): DetectedLocation {
  const { label, autoLabel } = computeBackupLocationLabels({
    kind: 'android-backup',
    path: resolved,
  });
  return {
    kind: 'android-backup',
    handlerId: 'android-folder',
    path: resolved,
    encrypted: false,
    label: label.replace('Android backup', 'Android folder backup'),
    autoLabel,
  };
}

async function prepareAndroidFolderSession(
  folderPath: string,
  locationId: string,
): Promise<AndroidAbSession> {
  const extractDir = path.join(ensureBackupCacheDir(locationId), 'extracted');
  if (path.resolve(folderPath) !== path.resolve(extractDir)) {
    fs.mkdirSync(extractDir, { recursive: true });
  }
  const useDir = fs.existsSync(path.join(folderPath, 'phone-db')) ? folderPath : folderPath;
  return {
    type: 'android',
    handlerId: 'android-folder',
    abPath: folderPath,
    encrypted: false,
    extractDir: useDir,
    folderRoot: folderPath,
  };
}

export const androidFolderHandler: BackupHandler = {
  id: 'android-folder',
  kind: 'android-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    if (isAndroidFolderBackup(resolved)) {
      return toDetectedAndroidFolder(resolved);
    }
    return null;
  },

  initSession(folderPath, locationId) {
    return prepareAndroidFolderSession(folderPath, locationId);
  },

  unlockSession(folderPath, locationId) {
    return prepareAndroidFolderSession(folderPath, locationId);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as AndroidAbSession | undefined;
    if (existing) return existing;
    return prepareAndroidFolderSession(location.path, location.id);
  },

  scan(location, index, onProgress, options) {
    return scanAndroidBackup(location, index, onProgress, options);
  },

  async resolvePhotoPath(photo, _location, _session) {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('Android folder backup media file not found');
  },
};

export { prepareAndroidFolderSession };
