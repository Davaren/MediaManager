import * as fs from 'fs';
import * as path from 'path';
import type { DetectedLocation } from './types';
import { readPlistFile } from './ios/plistUtil';
import { readAbHeader } from './android/abHeader';
import {
  findIosBackupCandidates,
  findManifestInDir,
  resolveIosBackupRootLenient,
  describeMissingIosBackup,
  hasIosBackupMarkers,
} from './ios/resolveRoot';
import { detectBackupHandler } from './handlers/registry';

const MEDIA_EXTENSIONS = new Set([
  '.jpg', '.jpeg', '.png', '.gif', '.webp', '.bmp', '.heic', '.heif',
  '.tif', '.tiff', '.mov', '.mp4', '.m4v', '.avi', '.mkv', '.3gp',
]);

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
    handlerId: iosRoot.manifestFormat === 'mbdb' ? 'ios-manifest-mbdb' : 'ios-manifest-db',
    path: iosRoot.path,
    encrypted: meta.encrypted ?? false,
    deviceName: meta.deviceName,
    productVersion: meta.productVersion,
    lastBackupDate: meta.lastBackupDate,
    label: meta.label,
  };
}

function toDetectedAndroidLocation(abPath: string): DetectedLocation {
  const header = readAbHeader(abPath);
  return {
    kind: 'android-backup',
    handlerId: 'android-ab',
    path: abPath,
    encrypted: header.encryption === 'AES-256',
    label: `Android backup (${path.basename(abPath)})`,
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
export function discoverNestedBackups(rootPath: string): DetectedLocation[] {
  const resolved = path.resolve(rootPath).toLowerCase();
  const detected: DetectedLocation[] = [];
  const seen = new Set<string>();

  for (const iosRoot of findIosBackupCandidates(rootPath)) {
    const key = iosRoot.path.toLowerCase();
    if (key === resolved || seen.has(key)) continue;
    seen.add(key);
    detected.push(toDetectedIosLocation(iosRoot));
  }

  for (const abPath of findNestedAndroidAbFiles(rootPath)) {
    const key = abPath.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    detected.push(toDetectedAndroidLocation(abPath));
  }

  return detected;
}

export function canAddAsFolder(inputPath: string): DetectedLocation | null {
  const resolved = path.resolve(inputPath);

  if (hasMediaFiles(resolved)) {
    const iosHint = describeMissingIosBackup(resolved);
    if (iosHint) throw new Error(iosHint);
    if (hasIosBackupMarkers(resolved)) {
      throw new Error(
        'This folder looks like an iOS backup but Manifest.db was not found. ' +
          'Select the device UUID folder under MobileSync\\Backup that contains Manifest.db.',
      );
    }
    return { kind: 'folder', path: resolved };
  }

  if (discoverNestedBackups(resolved).length > 0) {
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
      if (typeof plist.ProductVersion === 'string' && !meta.productVersion) {
        meta.productVersion = plist.ProductVersion;
      }
      if (plist['Last Backup Date'] instanceof Date) {
        meta.lastBackupDate = (plist['Last Backup Date'] as Date).toISOString();
      }
      if (plist.IsEncrypted === true) {
        meta.encrypted = true;
      }
    } catch {
      // ignore unreadable plist
    }
  }
  meta.label = meta.deviceName
    ? `iPhone — ${meta.deviceName}`
    : `iOS backup (${path.basename(backupRoot)})`;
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
      handlerId: iosRoot.manifestFormat === 'mbdb' ? 'ios-manifest-mbdb' : 'ios-manifest-db',
      path: iosRoot.path,
      encrypted: meta.encrypted ?? false,
      deviceName: meta.deviceName,
      productVersion: meta.productVersion,
      lastBackupDate: meta.lastBackupDate,
      label: meta.label,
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
        'This folder looks like an iOS backup but Manifest.db was not found. ' +
          'Select the device UUID folder under MobileSync\\Backup that contains Manifest.db.',
      );
    }
    return { kind: 'folder', path: resolved };
  }

  const iosHint = describeMissingIosBackup(resolved);
  if (iosHint) {
    throw new Error(iosHint);
  }

  throw new Error(
    'Could not detect a supported backup or media folder. Choose an iOS backup folder (with Manifest.db or Manifest.mbdb), an Android .ab file, or a folder containing photos.',
  );
}

export function isBackupLocation(kind?: string): boolean {
  return kind === 'ios-backup' || kind === 'android-backup';
}

export function isReadOnlyLocation(kind?: string): boolean {
  return isBackupLocation(kind);
}
