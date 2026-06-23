import type { ManagedLocation, PhotoSummary } from './shared/types';

export function isBackupLocationKind(kind?: string): boolean {
  return (
    kind === 'ios-backup' ||
    kind === 'android-backup' ||
    kind === 'takeout-backup' ||
    kind === 'smart-switch-backup' ||
    kind === 'icloud-backup'
  );
}

export function isBackupLocation(loc: Pick<{ kind?: string }, 'kind'>): boolean {
  return isBackupLocationKind(loc.kind);
}

export function isBackupPhoto(
  photo: PhotoSummary | undefined,
  locations: ManagedLocation[],
): boolean {
  if (!photo) return false;
  if (photo.fromBackup) return true;
  const loc = locations.find((l) => l.id === photo.locationId);
  return !!loc && isBackupLocationKind(loc.kind);
}

/**
 * Whether a photo originates from a backup source and is therefore eligible for the
 * "download from backup" action. Currently identical to {@link isBackupPhoto}; kept as a
 * named alias so call sites read intent at the action layer.
 */
export function isDownloadableBackupPhoto(
  photo: PhotoSummary | undefined,
  locations: ManagedLocation[],
): boolean {
  return isBackupPhoto(photo, locations);
}
