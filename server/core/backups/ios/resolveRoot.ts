import * as fs from 'fs';
import * as path from 'path';

export interface IosBackupRoot {
  path: string;
  manifestFormat: 'db' | 'mbdb' | 'mdinfo' | 'mdbackup';
}

function hasLegacyMdinfoFiles(dir: string): boolean {
  return listDirSafe(dir).some((name) => name.toLowerCase().endsWith('.mdinfo'));
}

function hasLegacyMdbackupFiles(dir: string): boolean {
  return listDirSafe(dir).some((name) => name.toLowerCase().endsWith('.mdbackup'));
}

function listDirSafe(dir: string): string[] {
  try {
    return fs.readdirSync(dir);
  } catch {
    return [];
  }
}

export function findManifestInDir(dir: string): IosBackupRoot | null {
  for (const name of listDirSafe(dir)) {
    const lower = name.toLowerCase();
    if (lower === 'manifest.db') {
      return { path: dir, manifestFormat: 'db' };
    }
    if (lower === 'manifest.mbdb') {
      return { path: dir, manifestFormat: 'mbdb' };
    }
  }
  if (hasIosBackupMarkers(dir) && hasLegacyMdinfoFiles(dir)) {
    return { path: dir, manifestFormat: 'mdinfo' };
  }
  if (hasIosBackupMarkers(dir) && hasLegacyMdbackupFiles(dir)) {
    return { path: dir, manifestFormat: 'mdbackup' };
  }
  return null;
}

/** True when Info.plist + Manifest.plist are present (typical iTunes/Finder backup layout). */
export function hasIosBackupMarkers(dir: string): boolean {
  const names = new Set(listDirSafe(dir).map((n) => n.toLowerCase()));
  return names.has('info.plist') && names.has('manifest.plist');
}

function manifestMtimeMs(root: IosBackupRoot): number {
  const fileName =
    root.manifestFormat === 'db'
      ? 'Manifest.db'
      : root.manifestFormat === 'mbdb'
        ? 'Manifest.mbdb'
        : 'Manifest.plist';
  const exact = path.join(root.path, fileName);
  if (fs.existsSync(exact)) {
    try {
      return fs.statSync(exact).mtimeMs;
    } catch {
      return 0;
    }
  }
  for (const name of listDirSafe(root.path)) {
    const lower = name.toLowerCase();
    if (
      lower === 'manifest.db' ||
      lower === 'manifest.mbdb' ||
      (lower === 'manifest.plist' &&
        (root.manifestFormat === 'mdinfo' || root.manifestFormat === 'mdbackup'))
    ) {
      try {
        return fs.statSync(path.join(root.path, name)).mtimeMs;
      } catch {
        return 0;
      }
    }
  }
  return 0;
}

/** Find iOS backup folders under inputPath (includes inputPath itself). */
export function findIosBackupCandidates(inputPath: string, maxDepth?: number): IosBackupRoot[] {
  const resolved = path.resolve(inputPath);
  const found: IosBackupRoot[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>();
  const unlimited = maxDepth === undefined;

  function addCandidate(dir: string): IosBackupRoot | null {
    const hit = findManifestInDir(dir);
    if (!hit) return null;
    const key = hit.path.toLowerCase();
    if (seen.has(key)) return null;
    seen.add(key);
    found.push(hit);
    return hit;
  }

  function walk(dir: string, depth: number): void {
    const visitKey = dir.toLowerCase();
    if (visited.has(visitKey)) return;
    visited.add(visitKey);

    if (addCandidate(dir)) return;

    if (!unlimited && depth >= maxDepth) return;

    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      walk(path.join(dir, entry.name), depth + 1);
    }
  }

  walk(resolved, 0);
  return found;
}

function pickNewestBackup(candidates: IosBackupRoot[]): IosBackupRoot {
  return [...candidates].sort((a, b) => manifestMtimeMs(b) - manifestMtimeMs(a))[0];
}

/**
 * Resolve a backup root for adding/importing. When several device folders exist under a
 * parent (e.g. MobileSync/Backup), picks the most recently modified backup.
 */
export function resolveIosBackupRootLenient(inputPath: string): IosBackupRoot | null {
  const candidates = findIosBackupCandidates(inputPath, 2);
  if (candidates.length === 0) return null;
  if (candidates.length === 1) return candidates[0];
  return pickNewestBackup(candidates);
}

/** Resolve the device backup folder (strict — errors when ambiguous). */
export function resolveIosBackupRoot(inputPath: string): IosBackupRoot {
  const resolved = path.resolve(inputPath);

  const direct = findManifestInDir(resolved);
  if (direct) return direct;

  const candidates = findIosBackupCandidates(resolved, 1).filter((c) => c.path.toLowerCase() !== resolved.toLowerCase());

  if (candidates.length === 1) return candidates[0];

  if (candidates.length > 1) {
    const names = candidates.map((c) => `  • ${path.basename(c.path)}`).join('\n');
    throw new Error(
      `Multiple iOS backups found. Select one device folder directly (the folder containing Manifest.db, Manifest.mbdb, or legacy .mdinfo / .mdbackup files):\n${names}`,
    );
  }

  throw new Error(
    'Could not find an iOS backup here. Select the device folder that contains Manifest.db, Manifest.mbdb, or legacy .mdinfo / .mdbackup files (e.g. ...\\MobileSync\\Backup\\<device-id>).',
  );
}

export function describeMissingIosBackup(inputPath: string): string | null {
  const resolved = path.resolve(inputPath);
  if (findManifestInDir(resolved) || findIosBackupCandidates(resolved).length > 0) return null;

  if (hasIosBackupMarkers(resolved)) {
    if (hasLegacyMdinfoFiles(resolved) || hasLegacyMdbackupFiles(resolved)) return null;
    return (
      'This folder has iOS backup metadata (Info.plist / Manifest.plist) but Manifest.db is missing. ' +
      'Choose the full device backup folder, or ensure files are downloaded if the folder is on OneDrive/iCloud Drive.'
    );
  }

  const nested = findIosBackupCandidates(resolved);
  if (nested.length === 0) {
    for (const name of listDirSafe(resolved)) {
      const child = path.join(resolved, name);
      try {
        if (fs.statSync(child).isDirectory() && hasIosBackupMarkers(child)) {
          return (
            `Found iOS backup files in "${name}" but Manifest.db is missing. Open that subfolder directly, ` +
            'or use the UUID folder that contains Manifest.db.'
          );
        }
      } catch {
        // ignore
      }
    }
  }

  return null;
}
