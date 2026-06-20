import type { BackupHandlerId } from '../handlers/types';
import type { IosBackupRoot } from './resolveRoot';

export function iosHandlerIdFromFormat(
  manifestFormat: IosBackupRoot['manifestFormat'],
): BackupHandlerId {
  if (manifestFormat === 'mbdb') return 'ios-manifest-mbdb';
  if (manifestFormat === 'mdinfo') return 'ios-manifest-mdinfo';
  return 'ios-manifest-db';
}
