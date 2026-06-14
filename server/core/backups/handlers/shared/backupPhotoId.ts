import * as crypto from 'crypto';
import type { BackupHandlerId } from '../types';

export function backupPhotoId(
  _handlerId: BackupHandlerId,
  locationId: string,
  key: string,
): string {
  return crypto.createHash('sha1').update(`${locationId}:${key}`.toLowerCase()).digest('hex');
}
