import type { LocationKind } from '../../../src/shared/types';
import type { BackupHandlerId } from './handlers/types';

export interface DetectedLocation {
  kind: LocationKind;
  handlerId?: BackupHandlerId;
  path: string;
  encrypted?: boolean;
  deviceName?: string;
  ownerName?: string;
  ownerPhone?: string;
  productVersion?: string;
  lastBackupDate?: string;
  label?: string;
  autoLabel?: string;
}

export interface BackupSessionBase {
  handlerId: BackupHandlerId;
}

export interface IosKeybagSession extends BackupSessionBase {
  type: 'ios';
  backupRoot: string;
  encrypted: boolean;
  keybag: import('./ios/keybag').Keybag | null;
  manifestFormat: 'db' | 'mbdb' | 'mdinfo' | 'mdbackup';
  manifestDbPath: string | null;
  manifestMbdbPath: string | null;
  manifestMdinfoRoot: string | null;
  manifestMdbackupRoot: string | null;
}

export interface AndroidAbSession extends BackupSessionBase {
  type: 'android';
  abPath: string;
  encrypted: boolean;
  password?: string;
  extractDir: string;
  abVersion?: number;
  /** Folder root when handler is android-folder (no .ab file). */
  folderRoot?: string;
}

export type BackupSession =
  | IosKeybagSession
  | AndroidAbSession
  | import('./handlers/takeout/googleTakeoutHandler').TakeoutSession
  | import('./handlers/icloud/icloudBackupHandler').IcloudBackupSession;

export interface LocationStatus {
  id: string;
  kind: LocationKind;
  label?: string;
  locked: boolean;
  encrypted: boolean;
}
