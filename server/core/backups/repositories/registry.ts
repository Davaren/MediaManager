import type { BackupHandlerId } from '../../../../src/shared/types';
import type { ManagedLocation } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { getBackupSession } from '../session';
import { AndroidAbRepository } from './android/androidAbRepository';
import { AndroidFolderRepository } from './android/androidFolderRepository';
import { SamsungSmartSwitchRepository } from './android/samsungSmartSwitchRepository';
import { IcloudBackupRepository } from './icloud/icloudBackupRepository';
import type { PhoneBackupRepository } from './interfaces/phoneBackupRepository';
import { IosManifestDbRepository } from './ios/iosManifestDbRepository';
import { IosManifestMbdbRepository } from './ios/iosManifestMbdbRepository';
import { IosManifestMdinfoRepository } from './ios/iosManifestMdinfoRepository';
import { IosManifestMdbackupRepository } from './ios/iosManifestMdbackupRepository';
import { GoogleTakeoutRepository } from './takeout/googleTakeoutRepository';

export type PhoneBackupRepositoryFactory = (
  location: ManagedLocation,
  index: PhotoIndex,
) => PhoneBackupRepository;

const REPOSITORY_FACTORIES: Record<BackupHandlerId, PhoneBackupRepositoryFactory> = {
  'ios-manifest-db': (location, index) => new IosManifestDbRepository(location, index),
  'ios-manifest-mbdb': (location, index) => new IosManifestMbdbRepository(location, index),
  'ios-manifest-mdinfo': (location, index) => new IosManifestMdinfoRepository(location, index),
  'ios-manifest-mdbackup': (location, index) => new IosManifestMdbackupRepository(location, index),
  'android-ab': (location, index) => new AndroidAbRepository(location, index),
  'android-folder': (location, index) => new AndroidFolderRepository(location, index),
  'samsung-smart-switch': (location, index) => new SamsungSmartSwitchRepository(location, index),
  'google-takeout': (location, index) => new GoogleTakeoutRepository(location, index),
  'icloud-backup': (location, index) => new IcloudBackupRepository(location, index),
};

export function createRepositoryForHandler(
  handlerId: BackupHandlerId,
  location: ManagedLocation,
  index: PhotoIndex,
): PhoneBackupRepository {
  const factory = REPOSITORY_FACTORIES[handlerId];
  if (!factory) throw new Error(`No phone backup repository for handler: ${handlerId}`);
  return factory(location, index);
}

export function resolveHandlerId(
  location: ManagedLocation,
): BackupHandlerId | undefined {
  const session = getBackupSession(location.id);
  return session?.handlerId ?? location.backupMeta?.handlerId;
}
