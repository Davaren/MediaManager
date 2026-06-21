import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation } from '../../../../src/shared/types';
import { ensureBackupCacheDir, getBackupSession } from '../../session';
import { decryptIosFileToCache } from '../../ios/decrypt';
import { loadIosManifest, resolveIosBlobPath } from '../../ios/manifest';
import {
  queryManifestBrowserHistoryRefs,
  type ManifestBrowserHistoryRef,
} from '../../ios/mediaQuery';
import { queryMbdbBrowserHistoryRefs } from '../../ios/mbdb';
import { queryMdinfoBrowserHistoryRefs } from '../../ios/mdinfo';
import { queryMdbackupBrowserHistoryRefs, resolveMdbackupBlobPath } from '../../ios/mdbackup';
import { backupPhotoId } from '../../handlers/shared/backupPhotoId';
import type { IosKeybagSession, AndroidAbSession } from '../../types';
import type { BrowserHistoryDbRef } from '../../handlers/types';
import { classifyBrowserHistoryPath } from './classify';
import {
  findAllAndroidBrowserHistoryDbs,
  isAndroidBrowserHistoryPath,
} from '../../android/mediaWalk';
import { androidPhoneDbDir } from '../../android/scanAndroidBackup';

async function decryptIosBrowserHistoryRef(
  session: IosKeybagSession,
  locationId: string,
  ref: ManifestBrowserHistoryRef,
): Promise<string | null> {
  const cachedExt = path.extname(ref.relativePath).toLowerCase() || '';
  const cacheDir = ensureBackupCacheDir(locationId);
  const cachedName = `${ref.fileID}${cachedExt || (ref.relativePath.toLowerCase().endsWith('/history') ? '' : '.db')}`;
  const cachedPath = path.join(cacheDir, cachedName);
  if (fs.existsSync(cachedPath)) return cachedPath;

  const blobPath =
    session.manifestFormat === 'mdbackup'
      ? resolveMdbackupBlobPath(session.backupRoot, ref.fileID)
      : resolveIosBlobPath(session.backupRoot, ref.fileID);
  if (!blobPath || !fs.existsSync(blobPath)) return null;

  const ext =
    path.extname(ref.relativePath).toLowerCase() ||
    (ref.relativePath.toLowerCase().endsWith('/history') ? '' : '.db');

  return decryptIosFileToCache(session, locationId, {
    id: backupPhotoId(session.handlerId, locationId, ref.fileID),
    path: blobPath,
    locationId,
    name: 'browser-history',
    ext: ext || '.db',
    kind: 'photo',
    size: fs.statSync(blobPath).size,
    mtimeMs: Date.now(),
    backupRef: {
      fileID: ref.fileID,
      relativePath: ref.relativePath,
      domain: ref.domain,
      fileBlob: ref.fileBlob,
    },
  });
}

async function discoverIosBrowserHistoryDbs(
  location: ManagedLocation,
): Promise<BrowserHistoryDbRef[]> {
  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session || session.type !== 'ios') return [];
  if (session.encrypted && !session.keybag && session.manifestFormat !== 'mdbackup') return [];

  const refs: { fileID: string; domain: string; relativePath: string; fileBlob: Buffer | null; protectionClass?: number; wrappedKeyB64?: string }[] = [];

  if (session.handlerId === 'ios-manifest-mbdb' && session.manifestMbdbPath) {
    for (const rec of queryMbdbBrowserHistoryRefs(session.manifestMbdbPath)) {
      refs.push({
        fileID: rec.fileID,
        domain: rec.domain,
        relativePath: rec.relativePath,
        fileBlob: null,
        protectionClass: rec.protectionClass,
        wrappedKeyB64: rec.wrappedKey?.toString('base64'),
      });
    }
  } else if (session.handlerId === 'ios-manifest-mdinfo' && session.manifestMdinfoRoot) {
    for (const rec of queryMdinfoBrowserHistoryRefs(session.manifestMdinfoRoot)) {
      refs.push({
        fileID: rec.fileID,
        domain: rec.domain,
        relativePath: rec.relativePath,
        fileBlob: null,
      });
    }
  } else if (session.handlerId === 'ios-manifest-mdbackup' && session.manifestMdbackupRoot) {
    for (const rec of queryMdbackupBrowserHistoryRefs(session.manifestMdbackupRoot)) {
      refs.push({
        fileID: rec.fileID,
        domain: rec.domain,
        relativePath: rec.relativePath,
        fileBlob: null,
      });
    }
  } else if (session.handlerId === 'ios-manifest-db') {
    const info = loadIosManifest(session.backupRoot, session.keybag);
    try {
      for (const ref of queryManifestBrowserHistoryRefs(info.manifestDb)) {
        refs.push(ref);
      }
    } finally {
      info.manifestDb.close();
    }
  }

  const results: BrowserHistoryDbRef[] = [];
  const seenPaths = new Set<string>();

  for (const ref of refs) {
    const { source, sourceLabel } = classifyBrowserHistoryPath(ref.relativePath);
    const manifestRef: ManifestBrowserHistoryRef = {
      fileID: ref.fileID,
      domain: ref.domain,
      relativePath: ref.relativePath,
      fileBlob: ref.fileBlob,
    };

    let dbPath: string | null = null;
    try {
      dbPath = await decryptIosBrowserHistoryRef(session, location.id, manifestRef);
    } catch {
      dbPath = null;
    }

    if (!dbPath || !fs.existsSync(dbPath) || seenPaths.has(dbPath)) continue;
    seenPaths.add(dbPath);
    results.push({
      dbPath,
      source,
      sourceLabel,
      relativePath: ref.relativePath,
    });
  }

  return results;
}

function discoverAndroidBrowserHistoryDbs(location: ManagedLocation): BrowserHistoryDbRef[] {
  const session = getBackupSession(location.id) as AndroidAbSession | undefined;
  if (!session || session.type !== 'android') return [];

  const dbPaths = findAllAndroidBrowserHistoryDbs(session.extractDir);
  const results: BrowserHistoryDbRef[] = [];
  const seenPaths = new Set<string>();

  for (const { dbPath, relativePath } of dbPaths) {
    if (seenPaths.has(dbPath)) continue;
    seenPaths.add(dbPath);
    const { source, sourceLabel } = classifyBrowserHistoryPath(relativePath);
    results.push({ dbPath, source, sourceLabel, relativePath });
  }

  return results;
}

export async function discoverBrowserHistoryDbs(
  location: ManagedLocation,
): Promise<BrowserHistoryDbRef[]> {
  if (location.kind === 'ios-backup') {
    return discoverIosBrowserHistoryDbs(location);
  }
  if (location.kind === 'android-backup') {
    return discoverAndroidBrowserHistoryDbs(location);
  }
  return [];
}

export function iosManifestHasBrowserHistory(session: IosKeybagSession): boolean {
  if (session.handlerId === 'ios-manifest-mbdb' && session.manifestMbdbPath) {
    return queryMbdbBrowserHistoryRefs(session.manifestMbdbPath).length > 0;
  }
  if (session.handlerId === 'ios-manifest-mdinfo' && session.manifestMdinfoRoot) {
    return queryMdinfoBrowserHistoryRefs(session.manifestMdinfoRoot).length > 0;
  }
  if (session.handlerId === 'ios-manifest-mdbackup' && session.manifestMdbackupRoot) {
    return queryMdbackupBrowserHistoryRefs(session.manifestMdbackupRoot).length > 0;
  }
  if (session.handlerId !== 'ios-manifest-db') return false;
  const info = loadIosManifest(session.backupRoot, session.keybag);
  try {
    return queryManifestBrowserHistoryRefs(info.manifestDb).length > 0;
  } finally {
    info.manifestDb.close();
  }
}

export function androidHasBrowserHistory(extractDir: string): boolean {
  const dbDir = androidPhoneDbDir(extractDir);
  if (!fs.existsSync(dbDir)) return false;
  let found = false;
  const walk = (dir: string): void => {
    if (found) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (found) return;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(dbDir, full).replace(/\\/g, '/');
        if (isAndroidBrowserHistoryPath(rel)) found = true;
      }
    }
  };
  walk(dbDir);
  return found;
}
