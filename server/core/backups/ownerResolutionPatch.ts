import type { ManagedLocation } from '../../../src/shared/types';
import { computeBackupLocationLabels, shouldUpdateBackupLabel } from './backupLocationLabel';
import { isBackupLocation } from './detect';

export interface OwnerResolutionPatch {
  backupMeta: Partial<NonNullable<ManagedLocation['backupMeta']>>;
  label?: string;
}

export function buildOwnerResolutionPatch(
  location: ManagedLocation,
  ownerName: string | undefined,
): OwnerResolutionPatch {
  if (!isBackupLocation(location.kind)) {
    return { backupMeta: {} };
  }

  const resolvedOwner = ownerName?.trim() || location.backupMeta?.ownerName?.trim();
  const { label, autoLabel } = computeBackupLocationLabels({
    ownerName: resolvedOwner,
    lastBackupDate: location.backupMeta?.lastBackupDate,
    productVersion: location.backupMeta?.productVersion,
    kind: location.kind!,
    deviceName: location.backupMeta?.deviceName,
    path: location.path,
  });

  const backupMeta: Partial<NonNullable<ManagedLocation['backupMeta']>> = {
    autoLabel,
  };
  if (resolvedOwner) backupMeta.ownerName = resolvedOwner;

  const patch: OwnerResolutionPatch = { backupMeta };
  if (shouldUpdateBackupLabel(location)) {
    patch.label = label;
  }
  return patch;
}
