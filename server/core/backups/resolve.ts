import type { PhotoRecord, ManagedLocation } from '../../../src/shared/types';
import { isBackupLocation } from './detect';
import { getBackupSession } from './session';
import { getHandlerForSession } from './handlers/registry';

export async function resolvePhotoDiskPath(
  photo: PhotoRecord,
  location: ManagedLocation | undefined,
): Promise<string> {
  if (!location || !isBackupLocation(location.kind)) {
    return photo.path;
  }

  const session = getBackupSession(location.id);
  if (!session) return photo.path;

  return getHandlerForSession(session).resolvePhotoPath(photo, location, session);
}
