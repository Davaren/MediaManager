import { backupPhotoId as sharedBackupPhotoId } from '../handlers/shared/backupPhotoId';

export function backupPhotoId(locationId: string, fileID: string): string {
  return sharedBackupPhotoId('ios-manifest-db', locationId, fileID);
}

export { scanIosBackupWithAdapter as scanIosBackup } from '../handlers/ios/scanIos';
