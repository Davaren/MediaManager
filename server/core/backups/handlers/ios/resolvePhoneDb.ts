import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation } from '../../../../src/shared/types';
import type { IosKeybagSession } from '../../types';
import { ensureBackupCacheDir, getBackupSession } from '../../session';
import { createIosManifestAdapter } from '../../ios/createManifestAdapter';
import { decryptIosFileToCache } from '../../ios/decrypt';
import { findManifestFileLike } from '../../ios/mediaQuery';
import { loadIosManifest, resolveIosBlobPath } from '../../ios/manifest';
import {
  estimateIosBackupBlobCoverage,
  formatIosBackupIncompleteHint,
} from '../../ios/backupCompleteness';
import { resolveMdbackupBlobPath } from '../../ios/mdbackup';
import { PhoneDbUnavailableError, phoneDbUnavailableMessage } from '../../phone/phoneDbErrors';
import { backupPhotoId } from '../shared/backupPhotoId';
import type { PhoneDbKey } from '../types';
import type { ManifestAdapter, ManifestFileRef } from '../types';
import {
  findCachedPhoneDbPath,
  IOS_DB_CANDIDATES,
} from './manifestAdapter';
import { sortIosDbCandidates, iosDbCandidateMatchesVersion } from '../../phone/dbPaths/sortCandidates';

function findCachedPhoneDbForKey(locationId: string, key: PhoneDbKey): string | null {
  if (key === 'browser-history') return null;
  for (const candidate of IOS_DB_CANDIDATES[key]) {
    if (candidate.wildcard) continue;
    const cached = findCachedPhoneDbPath(ensureBackupCacheDir(locationId), candidate.relativePath);
    if (cached) return cached;
  }
  return null;
}

function createAdapter(session: IosKeybagSession): ManifestAdapter {
  return createIosManifestAdapter(session);
}

function findIosPhoneDbRefInAdapter(
  session: IosKeybagSession,
  adapter: ManifestAdapter,
  key: PhoneDbKey,
  productVersion?: string,
): ManifestFileRef | null {
  if (key === 'browser-history') return null;
  const candidates = sortIosDbCandidates(IOS_DB_CANDIDATES[key], productVersion);
  let fileRef = key === 'mail' ? adapter.findMailDb() : null;

  if (!fileRef) {
    for (const candidate of candidates) {
      if (!iosDbCandidateMatchesVersion(productVersion, candidate)) continue;
      const pathPattern = candidate.relativePath;
      if (candidate.wildcard) {
        if (session.handlerId === 'ios-manifest-db') {
          const manifest = loadIosManifest(session.backupRoot, session.keybag);
          try {
            const likeHit = findManifestFileLike(manifest.manifestDb, pathPattern, 'HomeDomain');
            if (likeHit) {
              fileRef = {
                fileID: likeHit.fileID,
                relativePath: likeHit.relativePath ?? pathPattern.replace(/%/g, ''),
                fileBlob: likeHit.fileBlob,
              };
            }
          } finally {
            manifest.manifestDb.close();
          }
        } else {
          fileRef = adapter.findFileLike(pathPattern, 'HomeDomain');
        }
      } else {
        fileRef = adapter.findFile(pathPattern, 'HomeDomain');
      }
      if (fileRef) break;
    }
  }

  return fileRef;
}

export function findIosPhoneDbRef(session: IosKeybagSession, key: PhoneDbKey): ManifestFileRef | null {
  const adapter = createAdapter(session);
  try {
    return findIosPhoneDbRefInAdapter(session, adapter, key);
  } finally {
    adapter.close();
  }
}

export function iosManifestHasPhoneDb(session: IosKeybagSession, key: PhoneDbKey): boolean {
  return findIosPhoneDbRef(session, key) !== null;
}

export async function resolveIosPhoneDbPath(
  location: ManagedLocation,
  key: PhoneDbKey,
): Promise<string | null> {
  if (key === 'browser-history') return null;

  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session || session.type !== 'ios') return null;
  if (session.encrypted && !session.keybag && session.manifestFormat !== 'mdbackup') return null;

  const cached = findCachedPhoneDbForKey(location.id, key);
  if (cached) return cached;

  const adapter = createAdapter(session);
  try {
    const fileRef = findIosPhoneDbRefInAdapter(
      session,
      adapter,
      key,
      location.backupMeta?.productVersion,
    );
    if (!fileRef) return null;

    if (session.manifestFormat === 'mdbackup') {
      const ext = path.extname(fileRef.relativePath).toLowerCase() || '.db';
      const fileIdCache = path.join(ensureBackupCacheDir(location.id), `${fileRef.fileID}${ext}`);
      if (fs.existsSync(fileIdCache)) return fileIdCache;
    }

    const blobPath =
      session.manifestFormat === 'mdbackup'
        ? resolveMdbackupBlobPath(session.backupRoot, fileRef.fileID)
        : resolveIosBlobPath(session.backupRoot, fileRef.fileID);
    if (!blobPath || !fs.existsSync(blobPath)) {
      let message = phoneDbUnavailableMessage(fileRef.relativePath);
      if (session.manifestFormat === 'db') {
        try {
          const manifest = loadIosManifest(session.backupRoot, session.keybag);
          try {
            const hint = formatIosBackupIncompleteHint(
              estimateIosBackupBlobCoverage(session.backupRoot, manifest.manifestDb),
            );
            if (hint) message = `${message} ${hint}`;
          } finally {
            manifest.manifestDb.close();
          }
        } catch {
          // optional completeness enrichment
        }
      }
      throw new PhoneDbUnavailableError(key, fileRef.relativePath, message);
    }

    return await decryptIosFileToCache(session, location.id, {
      id: backupPhotoId(session.handlerId, location.id, fileRef.fileID),
      path: blobPath,
      locationId: location.id,
      name: key,
      ext: path.extname(fileRef.relativePath).toLowerCase() || '.db',
      kind: 'photo',
      size: fs.statSync(blobPath).size,
      mtimeMs: Date.now(),
      backupRef: {
        fileID: fileRef.fileID,
        relativePath: fileRef.relativePath,
        domain: 'HomeDomain',
        fileBlob: fileRef.fileBlob,
        ...(fileRef.protectionClass !== undefined && fileRef.wrappedKeyB64
          ? { protectionClass: fileRef.protectionClass, wrappedKeyB64: fileRef.wrappedKeyB64 }
          : {}),
      },
    });
  } finally {
    adapter.close();
  }
}

export async function phoneDbExists(location: ManagedLocation, key: PhoneDbKey): Promise<boolean> {
  try {
    const dbPath = await resolveIosPhoneDbPath(location, key);
    return !!dbPath && fs.existsSync(dbPath);
  } catch (err) {
    if (err instanceof PhoneDbUnavailableError) return false;
    throw err;
  }
}
