import * as path from 'path';
import type { LocationKind, ManagedLocation } from '../../../src/shared/types';

export function formatBackupDateLabel(iso: string | undefined): string | undefined {
  if (!iso?.trim()) return undefined;
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return undefined;
  return new Date(ms).toLocaleDateString('en-US', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function formatPhoneType(kind: LocationKind, productVersion?: string): string {
  if (kind === 'android-backup') return 'Android';
  if (kind === 'takeout-backup') return 'Google Takeout';
  if (kind === 'smart-switch-backup') return 'Samsung Smart Switch';
  if (kind === 'icloud-backup') return 'iCloud backup';
  if (productVersion?.trim()) return `iOS ${productVersion.trim()}`;
  return 'iPhone';
}

export function formatBackupLocationLabel(input: {
  ownerName?: string;
  lastBackupDate?: string;
  productVersion?: string;
  kind: LocationKind;
}): string | undefined {
  const ownerName = input.ownerName?.trim();
  if (!ownerName) return undefined;
  const datePart = formatBackupDateLabel(input.lastBackupDate);
  const phoneType = formatPhoneType(input.kind, input.productVersion);
  if (datePart) return `${ownerName} - ${datePart} ${phoneType}`;
  return `${ownerName} - ${phoneType}`;
}

export function fallbackBackupLocationLabel(input: {
  kind: LocationKind;
  deviceName?: string;
  path: string;
}): string {
  if (input.kind === 'android-backup') {
    return `Android backup (${path.basename(input.path)})`;
  }
  if (input.kind === 'takeout-backup') {
    return `Google Takeout (${path.basename(input.path)})`;
  }
  if (input.kind === 'smart-switch-backup') {
    return `Samsung Smart Switch (${path.basename(input.path)})`;
  }
  if (input.kind === 'icloud-backup') {
    return `iCloud backup (${path.basename(input.path)})`;
  }
  if (input.deviceName?.trim()) {
    return `iPhone — ${input.deviceName.trim()}`;
  }
  return `iOS backup (${path.basename(input.path)})`;
}

export function computeBackupLocationLabels(input: {
  ownerName?: string;
  lastBackupDate?: string;
  productVersion?: string;
  kind: LocationKind;
  deviceName?: string;
  path: string;
}): { label: string; autoLabel: string } {
  const withOwner = formatBackupLocationLabel(input);
  if (withOwner) {
    return { label: withOwner, autoLabel: withOwner };
  }
  const fallback = fallbackBackupLocationLabel(input);
  return { label: fallback, autoLabel: fallback };
}

export function shouldUpdateBackupLabel(location: ManagedLocation): boolean {
  if (location.backupMeta?.labelCustomized) return false;
  const autoLabel = location.backupMeta?.autoLabel;
  if (!location.label?.trim()) return true;
  if (autoLabel && location.label === autoLabel) return true;
  return false;
}

/** Prefer owner name, then device name, then location label. */
export function backupDisplayName(location: ManagedLocation): string {
  return (
    location.backupMeta?.ownerName?.trim() ||
    location.backupMeta?.deviceName?.trim() ||
    location.label?.trim() ||
    'Phone backup'
  );
}
