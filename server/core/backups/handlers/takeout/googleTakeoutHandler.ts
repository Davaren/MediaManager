import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhotoRecord } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { ScanProgress } from '../../../../src/shared/types';
import type { ScanLocationOptions } from '../../../scanner';
import type { BackupSession, DetectedLocation } from '../../types';
import { computeBackupLocationLabels } from '../../backupLocationLabel';
import { getBackupSession, ensureBackupCacheDir } from '../../session';
import type { BackupHandler } from '../types';

export interface TakeoutSession {
  type: 'takeout';
  handlerId: 'google-takeout';
  takeoutRoot: string;
}

function findTakeoutRoot(resolved: string): string | null {
  const base = path.basename(resolved).toLowerCase();
  if (base === 'takeout') return resolved;
  const nested = path.join(resolved, 'Takeout');
  if (fs.existsSync(nested) && fs.statSync(nested).isDirectory()) return nested;
  const markers = ['Mail', 'Contacts', 'Calendar', 'Keep'];
  try {
    if (fs.statSync(resolved).isDirectory()) {
      const entries = fs.readdirSync(resolved);
      if (markers.filter((m) => entries.some((e) => e.toLowerCase() === m.toLowerCase())).length >= 2) {
        return resolved;
      }
    }
  } catch {
    return null;
  }
  return null;
}

export const googleTakeoutHandler: BackupHandler = {
  id: 'google-takeout',
  kind: 'takeout-backup',

  detect(inputPath: string): DetectedLocation | null {
    const resolved = path.resolve(inputPath);
    const root = findTakeoutRoot(resolved);
    if (!root) return null;
    const { label, autoLabel } = computeBackupLocationLabels({
      kind: 'takeout-backup',
      path: root,
    });
    return {
      kind: 'takeout-backup',
      handlerId: 'google-takeout',
      path: root,
      encrypted: false,
      label: label || 'Google Takeout',
      autoLabel,
    };
  },

  async initSession(takeoutRoot, locationId): Promise<TakeoutSession> {
    ensureBackupCacheDir(locationId);
    return { type: 'takeout', handlerId: 'google-takeout', takeoutRoot };
  },

  async unlockSession(takeoutRoot, locationId): Promise<TakeoutSession> {
    return this.initSession(takeoutRoot, locationId);
  },

  async ensureSession(location: ManagedLocation): Promise<BackupSession> {
    const existing = getBackupSession(location.id) as TakeoutSession | undefined;
    if (existing) return existing;
    return { type: 'takeout', handlerId: 'google-takeout', takeoutRoot: location.path };
  },

  async scan(
    _location: ManagedLocation,
    _index: PhotoIndex,
    onProgress: (p: ScanProgress) => void,
    _options?: ScanLocationOptions,
  ): Promise<void> {
    onProgress({ phase: 'scanning', processed: 0, found: 0, currentFolder: 'Google Takeout' });
    onProgress({ phase: 'done', processed: 0, found: 0 });
  },

  async resolvePhotoPath(photo: PhotoRecord): Promise<string> {
    if (fs.existsSync(photo.path)) return photo.path;
    throw new Error('Takeout photo not found');
  },
};
