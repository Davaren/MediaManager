import * as fs from 'fs';
import * as path from 'path';
import type { DetectedLocation } from './types';
import { readPlistFile } from './ios/plistUtil';
import { readAbHeader } from './android/abHeader';
import { yieldIfBusy } from '../asyncUtils';
import {
  computeBackupLocationLabels,
} from './backupLocationLabel';
import { resolveOwnerFromDeviceName, resolveOwnerFromIosPlist } from './resolveOwner';
import {
  findIosBackupCandidates,
  findManifestInDir,
  resolveIosBackupRootLenient,
  describeMissingIosBackup,
  hasIosBackupMarkers,
} from './ios/resolveRoot';
import { detectBackupHandler } from './handlers/registry';
import { iosHandlerIdFromFormat } from './ios/handlerId';

const MEDIA_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif',
  '.tif', '.tiff', '.mov', '.mp4', '.m4v', '.avi', '.mkv', '.3gp',
]);

/** Max depth for lightweight nested-backup probes during add-location. */
export const NESTED_BACKUP_PROBE_DEPTH = 8;

const YIELD_INTERVAL_MS = 16;

function hasMediaFiles(dir: string, depth = 0): boolean {
  if (depth > 4) return false;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return false;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isFile()) {
      const ext = path.extname(entry.name).toLowerCase();
      if (MEDIA_EXTENSIONS.has(ext)) return true;
    } else if (entry.isDirectory()) {
      const lower = entry.name.toLowerCase();
      if (lower === 'dcim' || lower === 'camera' || lower === 'pictures') {
        if (hasMediaFiles(full, depth + 1)) return true;
      } else if (depth < 2 && hasMediaFiles(full, depth + 1)) {
        return true;
      }
    }
  }
  return false;
}

export function isAndroidAbFile(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(14);
    fs.readSync(fd, buf, 0, 14, 0);
    fs.closeSync(fd);
    return buf.toString('utf8') === 'ANDROID BACKUP';
  } catch {
    return false;
  }
}

function toDetectedIosLocation(iosRoot: import('./ios/resolveRoot').IosBackupRoot): DetectedLocation {
  const meta = readIosBackupMeta(iosRoot.path);
  return {
    kind: 'ios-backup',
    handlerId: iosHandlerIdFromFormat(iosRoot.manifestFormat),
    path: iosRoot.path,
    encrypted: iosRoot.manifestFormat === 'mdbackup' ? false : (meta.encrypted ?? false),
    deviceName: meta.deviceName,
    ownerName: meta.ownerName,
    ownerPhone: meta.ownerPhone,
    productVersion: meta.productVersion,
    lastBackupDate: meta.lastBackupDate,
    label: meta.label,
    autoLabel: meta.autoLabel,
  };
}

function toDetectedAndroidLocation(abPath: string): DetectedLocation {
  const header = readAbHeader(abPath);
  const { label, autoLabel } = computeBackupLocationLabels({
    kind: 'android-backup',
    path: abPath,
  });
  return {
    kind: 'android-backup',
    handlerId: 'android-ab',
    path: abPath,
    encrypted: header.encryption === 'AES-256',
    label,
    autoLabel,
  };
}

function findNestedAndroidAbFiles(rootPath: string, maxDepth?: number): string[] {
  const resolved = path.resolve(rootPath);
  const found: string[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>();
  const unlimited = maxDepth === undefined;

  function walk(dir: string, depth: number): void {
    const visitKey = dir.toLowerCase();
    if (visited.has(visitKey)) return;
    visited.add(visitKey);

    if (findManifestInDir(dir)) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isFile()) {
        if (entry.name.toLowerCase().endsWith('.ab') && isAndroidAbFile(full)) {
          const key = full.toLowerCase();
          if (!seen.has(key)) {
            seen.add(key);
            found.push(full);
          }
        }
      } else if (entry.isDirectory()) {
        if (unlimited || depth < maxDepth) {
          walk(full, depth + 1);
        }
      }
    }
  }

  walk(resolved, 0);
  return found;
}

/** True when the selected path itself is a backup root (not a parent containing nested backups). */
export function isDirectBackupRoot(inputPath: string): boolean {
  const resolved = path.resolve(inputPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    return false;
  }

  if (stat.isFile()) {
    return isAndroidAbFile(resolved) || resolved.toLowerCase().endsWith('.ab');
  }

  if (findIosBackupCandidates(resolved, 0).length > 0) return true;

  const abFiles = fs.readdirSync(resolved).filter((f) => f.toLowerCase().endsWith('.ab'));
  if (abFiles.length === 1) {
    const abPath = path.join(resolved, abFiles[0]);
    return isAndroidAbFile(abPath);
  }

  return false;
}

/** Find all nested phone backups under rootPath, excluding rootPath itself. */
export function discoverNestedBackups(
  rootPath: string,
  maxDepth?: number,
): DetectedLocation[] {
  const resolved = path.resolve(rootPath).toLowerCase();
  const detected: DetectedLocation[] = [];
  const seen = new Set<string>();

  for (const iosRoot of findIosBackupCandidates(rootPath, maxDepth)) {
    const key = iosRoot.path.toLowerCase();
    if (key === resolved || seen.has(key)) continue;
    seen.add(key);
    detected.push(toDetectedIosLocation(iosRoot));
  }

  for (const abPath of findNestedAndroidAbFiles(rootPath, maxDepth)) {
    const key = abPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    detected.push(toDetectedAndroidLocation(abPath));
  }

  return detected;
}

/** Lightweight probe for nested backups when validating a folder mount. */
export function hasNestedBackupsProbe(
  rootPath: string,
  maxDepth = NESTED_BACKUP_PROBE_DEPTH,
): boolean {
  const resolved = path.resolve(rootPath).toLowerCase();
  for (const iosRoot of findIosBackupCandidates(rootPath, maxDepth)) {
    if (iosRoot.path.toLowerCase() !== resolved) return true;
  }
  return findNestedAndroidAbFiles(rootPath, maxDepth).length > 0;
}

/** Discover nested backups cooperatively for background registration after mount. */
export async function* discoverNestedBackupsAsync(
  rootPath: string,
): AsyncGenerator<DetectedLocation> {
  const resolved = path.resolve(rootPath).toLowerCase();
  const seen = new Set<string>();
  let lastYieldMs = Date.now();

  for (const iosRoot of findIosBackupCandidates(rootPath)) {
    const key = iosRoot.path.toLowerCase();
    if (key === resolved || seen.has(key)) continue;
    seen.add(key);
    yield toDetectedIosLocation(iosRoot);
    lastYieldMs = await yieldIfBusy(lastYieldMs, YIELD_INTERVAL_MS);
  }

  for (const abPath of findNestedAndroidAbFiles(rootPath)) {
    const key = abPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    yield toDetectedAndroidLocation(abPath);
    lastYieldMs = await yieldIfBusy(lastYieldMs, YIELD_INTERVAL_MS);
  }
}

export function canAddAsFolder(inputPath: string): DetectedLocation | null {
  const resolved = path.resolve(inputPath);

  if (hasMediaFiles(resolved)) {
    const iosHint = describeMissingIosBackup(resolved);
    if (iosHint) throw new Error(iosHint);
    if (hasIosBackupMarkers(resolved)) {
      throw new Error(
        'This folder looks like an iOS backup but no supported manifest was found. ' +
          'Select the device UUID folder under MobileSync\\Backup that contains Manifest.db, Manifest.mbdb, or legacy .mdbackup files.',
      );
    }
    return { kind: 'folder', path: resolved };
  }

  if (hasNestedBackupsProbe(resolved)) {
    return { kind: 'folder', path: resolved };
  }

  return null;
}

export function readIosBackupMeta(backupRoot: string): Partial<DetectedLocation> {
  const meta: Partial<DetectedLocation> = {};
  const infoPath = path.join(backupRoot, 'Info.plist');
  const manifestPath = path.join(backupRoot, 'Manifest.plist');
  for (const plistPath of [infoPath, manifestPath]) {
    try {
      const plist = readPlistFile(plistPath);
      if (typeof plist.DeviceName === 'string' && !meta.deviceName) {
        meta.deviceName = plist.DeviceName;
      }
      if (typeof plist['Device Name'] === 'string' && !meta.deviceName) {
        meta.deviceName = plist['Device Name'];
      }
      if (typeof plist.ProductVersion === 'string' && !meta.productVersion) {
        meta.productVersion = plist.ProductVersion;
      }
      if (typeof plist['Product Version'] === 'string' && !meta.productVersion) {
        meta.productVersion = plist['Product Version'];
      }
      if (plist['Last Backup Date'] instanceof Date) {
        meta.lastBackupDate = (plist['Last Backup Date'] as Date).toISOString();
      }
      if (plist.IsEncrypted === true || plist.IsEncrypted === 1) {
        meta.encrypted = true;
      }
      const parsedOwner = resolveOwnerFromIosPlist(plist as Record<string, unknown>);
      if (parsedOwner.ownerName && !meta.ownerName) meta.ownerName = parsedOwner.ownerName;
      if (parsedOwner.ownerPhone && !meta.ownerPhone) meta.ownerPhone = parsedOwner.ownerPhone;
    } catch {
      // ignore unreadable plist
    }
  }

  if (!meta.ownerName && meta.deviceName) {
    meta.ownerName = resolveOwnerFromDeviceName(meta.deviceName);
  }

  const { label, autoLabel } = computeBackupLocationLabels({
    ownerName: meta.ownerName,
    lastBackupDate: meta.lastBackupDate,
    productVersion: meta.productVersion,
    kind: 'ios-backup',
    deviceName: meta.deviceName,
    path: backupRoot,
  });
  meta.label = label;
  meta.autoLabel = autoLabel;
  if (findManifestInDir(backupRoot)?.manifestFormat === 'mdbackup') {
    meta.encrypted = false;
  }
  return meta;
}

export function detectLocationKind(inputPath: string): DetectedLocation {
  const resolved = path.resolve(inputPath);
  let stat: fs.Stats;
  try {
    stat = fs.statSync(resolved);
  } catch {
    throw new Error('Path does not exist or is not accessible.');
  }

  const backupDetected = detectBackupHandler(resolved);
  if (backupDetected) {
    return backupDetected.detected;
  }

  if (stat.isFile()) {
    throw new Error('Unsupported file type. Choose an Android .ab backup file or a backup folder.');
  }

  const iosRoot = resolveIosBackupRootLenient(resolved);

  if (iosRoot) {
    const meta = readIosBackupMeta(iosRoot.path);
    return {
      kind: 'ios-backup',
      handlerId: iosHandlerIdFromFormat(iosRoot.manifestFormat),
      path: iosRoot.path,
      encrypted: iosRoot.manifestFormat === 'mdbackup' ? false : (meta.encrypted ?? false),
      deviceName: meta.deviceName,
      ownerName: meta.ownerName,
      ownerPhone: meta.ownerPhone,
      productVersion: meta.productVersion,
      lastBackupDate: meta.lastBackupDate,
      label: meta.label,
      autoLabel: meta.autoLabel,
    };
  }

  const abFiles = fs.readdirSync(resolved).filter((f) => f.toLowerCase().endsWith('.ab'));
  if (abFiles.length === 1) {
    const abPath = path.join(resolved, abFiles[0]);
    if (isAndroidAbFile(abPath)) {
      return toDetectedAndroidLocation(abPath);
    }
  }

  if (hasMediaFiles(resolved)) {
    const iosHint = describeMissingIosBackup(resolved);
    if (iosHint) {
      throw new Error(iosHint);
    }
    if (hasIosBackupMarkers(resolved)) {
      throw new Error(
        'This folder looks like an iOS backup but no supported manifest was found. ' +
          'Select the device UUID folder under MobileSync\\Backup that contains Manifest.db, Manifest.mbdb, or legacy .mdbackup files.',
      );
    }
    return { kind: 'folder', path: resolved };
  }

  const iosHint = describeMissingIosBackup(resolved);
  if (iosHint) {
    throw new Error(iosHint);
  }

  throw new Error(
    'Could not detect a supported backup or media folder. Choose an iOS backup folder, Android .ab or folder backup, Google Takeout, Samsung Smart Switch export, or a folder containing photos.',
  );
}

export function isBackupLocation(kind?: string): boolean {
  return (
    kind === 'ios-backup' ||
    kind === 'android-backup' ||
    kind === 'takeout-backup' ||
    kind === 'smart-switch-backup' ||
    kind === 'icloud-backup'
  );
}

export function isReadOnlyLocation(kind?: string): boolean {
  return isBackupLocation(kind);
}
