import type { LocationKind } from '../../../src/shared/types';
import type { BackupHandlerId } from './handlers/types';

export interface DetectedLocation {
  kind: LocationKind;
  handlerId?: BackupHandlerId;
  path: string;
  encrypted?: boolean;
  deviceName?: string;
  productVersion?: string;
  lastBackupDate?: string;
  label?: string;
}

export interface BackupSessionBase {
  handlerId: BackupHandlerId;
}

export interface IosKeybagSession extends BackupSessionBase {
  type: 'ios';
  backupRoot: string;
  encrypted: boolean;
  keybag: import('./ios/keybag').Keybag | null;
  manifestFormat: 'db' | 'mbdb';
  manifestDbPath: string | null;
  manifestMbdbPath: string | null;
}

export interface AndroidAbSession extends BackupSessionBase {
  type: 'android';
  abPath: string;
  encrypted: boolean;
  password?: string;
  extractDir: string;
}

export type BackupSession = IosKeybagSession | AndroidAbSession;

export interface LocationStatus {
  id: string;
  kind: LocationKind;
  label?: string;
  locked: boolean;
  encrypted: boolean;
}
