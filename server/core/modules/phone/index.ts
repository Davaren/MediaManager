/** Phone / backup module public API — re-exports from core backup handlers. */
export { PhoneBrowserService } from '../../backups/phone/service';
export { AppDataService } from '../../backups/phone/appDataService';
export { buildPhoneDetectionMeta } from '../../backups/phone/detectionMeta';
export {
  canAddAsFolder,
  detectLocationKind,
  discoverNestedBackupsAsync,
  isBackupLocation,
  isDirectBackupRoot,
  isReadOnlyLocation,
} from '../../backups/detect';
export { resolvePhotoDiskPath } from '../../backups/resolve';
export { applyBackupOwnerResolution } from '../../backups/resolveOwner';
export {
  clearBackupSession,
  getBackupSession,
  setBackupSession,
} from '../../backups/session';
export {
  getBackupHandler,
  getHandlerForKindAndPath,
  getHandlerForLocation,
} from '../../backups/handlers/registry';
export { runPhoneBackupExport } from '../../backups/export/runPhoneBackupExport';
export { refreshPhoneBackupRepository } from '../../backups/repositories/factory';
export { describeMissingIosBackup } from '../../backups/ios/resolveRoot';
export type { IosKeybagSession } from '../../backups/types';
