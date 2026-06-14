import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation } from '../../../../src/shared/types';
import type { IosKeybagSession } from '../../types';
import { ensureBackupCacheDir, getBackupSession } from '../../session';
import { decryptIosFileToCache } from '../../ios/decrypt';
import { findManifestFileLike } from '../../ios/mediaQuery';
import { loadIosManifest } from '../../ios/manifest';
import { backupPhotoId } from '../shared/backupPhotoId';
import type { PhoneDbKey } from '../types';
import type { ManifestAdapter } from '../types';
import {
  createManifestDbAdapter,
  createManifestMbdbAdapter,
  findCachedPhoneDbPath,
  IOS_DB_CANDIDATES,
} from './manifestAdapter';

function findCachedPhoneDbForKey(locationId: string, key: PhoneDbKey): string | null {
  for (const candidate of IOS_DB_CANDIDATES[key]) {
    if (candidate.includes('%')) continue;
    const cached = findCachedPhoneDbPath(ensureBackupCacheDir(locationId), candidate);
    if (cached) return cached;
  }
  return null;
}

function createAdapter(session: IosKeybagSession): ManifestAdapter {
  return session.handlerId === 'ios-manifest-mbdb'
    ? createManifestMbdbAdapter(session)
    : createManifestDbAdapter(session);
}

export async function resolveIosPhoneDbPath(
  location: ManagedLocation,
  key: PhoneDbKey,
): Promise<string | null> {
  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session || session.type !== 'ios') return null;
  if (session.encrypted && !session.keybag) return null;

  const cached = findCachedPhoneDbForKey(location.id, key);
  if (cached) return cached;

  try {
    const adapter = createAdapter(session);
    try {
    const candidates = IOS_DB_CANDIDATES[key];
    let fileRef = key === 'mail' ? adapter.findMailDb() : null;

    if (!fileRef) {
      for (const candidate of candidates) {
        if (candidate.includes('%')) {
          if (session.handlerId === 'ios-manifest-db') {
            const manifest = loadIosManifest(session.backupRoot, session.keybag);
            try {
              const likeHit = findManifestFileLike(manifest.manifestDb, candidate, 'HomeDomain');
              if (likeHit) {
                fileRef = {
                  fileID: likeHit.fileID,
                  relativePath: likeHit.relativePath ?? candidate.replace(/%/g, ''),
                  fileBlob: likeHit.fileBlob,
                };
              }
            } finally {
              manifest.manifestDb.close();
            }
          }
        } else {
          fileRef = adapter.findFile(candidate, 'HomeDomain');
        }
        if (fileRef) break;
      }
    }

    if (!fileRef) return null;

    return await decryptIosFileToCache(session, location.id, {
      id: backupPhotoId(session.handlerId, location.id, fileRef.fileID),
      path: adapter.resolveBlobPath(fileRef.fileID) ?? '',
      locationId: location.id,
      name: key,
      ext: '.db',
      kind: 'photo',
      size: 0,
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
  } catch {
    return null;
  }
}

export async function phoneDbExists(location: ManagedLocation, key: PhoneDbKey): Promise<boolean> {
  const dbPath = await resolveIosPhoneDbPath(location, key);
  return !!dbPath && fs.existsSync(dbPath);
}
