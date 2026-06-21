import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import type { PhoneDbKey } from '../../handlers/types';

export function backupMediaCounts(index: PhotoIndex, locationId: string): {
  mail: boolean;
  music: boolean;
  camera: boolean;
} {
  let music = false;
  let camera = false;
  index.forEachByLocation(locationId, (photo) => {
    const source = photo.backupRef?.source;
    if (source === 'music') music = true;
    if (source === 'camera') camera = true;
  });
  return { mail: false, music, camera };
}

export function parseLastBackupMs(lastBackupDate?: string): number | undefined {
  if (!lastBackupDate) return undefined;
  const ms = Date.parse(lastBackupDate);
  return Number.isFinite(ms) ? ms : undefined;
}

export function buildDeviceInfo(location: ManagedLocation) {
  return {
    name: location.backupMeta?.deviceName ?? location.label,
    ownerName: location.backupMeta?.ownerName,
    osVersion: location.backupMeta?.productVersion,
    lastBackupDate: parseLastBackupMs(location.backupMeta?.lastBackupDate),
  };
}

export const PHONE_DB_KEYS: PhoneDbKey[] = [
  'sms',
  'contacts',
  'calendar',
  'notes',
  'mail',
  'call-history',
  'voicemail',
  'browser-history',
];
