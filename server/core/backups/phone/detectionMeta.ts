import type { ManagedLocation, PhonePlatformId } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { getBackupSession } from '../session';
import type { PhoneDbKey } from '../handlers/types';
import { getOrCreatePhoneBackupRepository } from '../repositories/factory';
import { detectPhoneSchemasForPaths } from './platform';
import type { AndroidAbSession, IosKeybagSession } from '../types';
import { readAbHeader } from '../android/abHeader';
import * as fs from 'fs';

export async function collectPhoneDbPaths(
  location: ManagedLocation,
  index: PhotoIndex,
): Promise<Partial<Record<PhoneDbKey, string | null>>> {
  const session = getBackupSession(location.id);
  if (!session) return {};

  const repo = getOrCreatePhoneBackupRepository(location, index);
  const keys: PhoneDbKey[] = [
    'sms',
    'contacts',
    'calendar',
    'notes',
    'mail',
    'call-history',
    'voicemail',
    'browser-history',
  ];
  const paths: Partial<Record<PhoneDbKey, string | null>> = {};
  await Promise.all(
    keys.map(async (key) => {
      try {
        paths[key] = await repo.resolveDbPath(key);
      } catch {
        paths[key] = null;
      }
    }),
  );
  return paths;
}

export async function buildPhoneDetectionMeta(
  location: ManagedLocation,
  index: PhotoIndex,
): Promise<NonNullable<ManagedLocation['backupMeta']>> {
  const session = getBackupSession(location.id);
  const platform: PhonePlatformId =
    location.kind === 'android-backup' || location.kind === 'smart-switch-backup'
      ? 'android'
      : 'ios';
  const paths = await collectPhoneDbPaths(location, index);
  const phoneSchemas = detectPhoneSchemasForPaths(platform, paths);

  const meta: NonNullable<ManagedLocation['backupMeta']> = {
    ...location.backupMeta,
    handlerId: session?.handlerId ?? location.backupMeta?.handlerId,
    detectedAt: Date.now(),
    phoneSchemas: Object.keys(phoneSchemas).length > 0 ? phoneSchemas : undefined,
  };

  if (session?.type === 'ios') {
    meta.manifestFormat = (session as IosKeybagSession).manifestFormat;
  }
  if (session?.type === 'android') {
    try {
      const abPath = (session as AndroidAbSession).abPath;
      if (abPath && fs.existsSync(abPath)) {
        meta.abVersion = readAbHeader(abPath).version;
      }
    } catch {
      // ignore
    }
  }

  return meta;
}
