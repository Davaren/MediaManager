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
