import * as fs from 'fs';
import type { ManagedLocation, PhoneVoicemailEntry } from '../../../../../src/shared/types';
import type { IosKeybagSession } from '../../types';
import { getBackupSession } from '../../session';
import { createIosManifestAdapter } from '../../ios/createManifestAdapter';
import { decryptIosFileToCache } from '../../ios/decrypt';
import { resolveIosBlobPath } from '../../ios/manifest';
import { backupPhotoId } from '../../handlers/shared/backupPhotoId';

const MEDIA_DOMAINS = ['HomeDomain', 'WirelessDomain', 'MediaDomain'] as const;

export async function resolveIosVoicemailAudioPath(
  location: ManagedLocation,
  entry: PhoneVoicemailEntry,
): Promise<string | null> {
  if (!entry.audioRelativePath) return null;

  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session || session.type !== 'ios') return null;
  if (session.encrypted && !session.keybag && session.manifestFormat !== 'mdbackup') return null;

  const adapter = createIosManifestAdapter(session);
  try {
    let fileRef = null;
    for (const domain of MEDIA_DOMAINS) {
      fileRef = adapter.findFile(entry.audioRelativePath, domain);
      if (fileRef) break;
    }
    if (!fileRef) {
      const fileName = entry.audioRelativePath.split('/').pop();
      if (fileName) {
        for (const domain of MEDIA_DOMAINS) {
          fileRef = adapter.findFileLike(`%${fileName}`, domain);
          if (fileRef) break;
        }
      }
    }
    if (!fileRef) return null;

    const blobPath = adapter.resolveBlobPath(fileRef.fileID);
    if (!blobPath || !fs.existsSync(blobPath)) return null;

    if (!session.encrypted) return blobPath;

    return decryptIosFileToCache(session, location.id, {
      id: backupPhotoId(session.handlerId, location.id, fileRef.fileID),
      path: blobPath,
      locationId: location.id,
      name: entry.audioRelativePath.split('/').pop() ?? 'voicemail',
      ext: '.amr',
      kind: 'audio',
      size: 0,
      mtimeMs: entry.dateMs || Date.now(),
      backupRef: {
        fileID: fileRef.fileID,
        relativePath: entry.audioRelativePath,
        domain: 'HomeDomain',
      },
    });
  } finally {
    adapter.close();
  }
}

export function createIosVoicemailAudioChecker(
  location: ManagedLocation,
): (relativePath: string) => boolean {
  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session || session.type !== 'ios') return () => false;

  const backupRoot = session.backupRoot;
  return (relativePath: string) => {
    const adapter = createIosManifestAdapter(session);
    try {
      for (const domain of MEDIA_DOMAINS) {
        const fileRef = adapter.findFile(relativePath, domain);
        if (!fileRef) continue;
        const blobPath = adapter.resolveBlobPath(fileRef.fileID);
        if (blobPath && fs.existsSync(blobPath)) return true;
      }
      const fileName = relativePath.split('/').pop();
      if (!fileName) return false;
      for (const domain of MEDIA_DOMAINS) {
        const fileRef = adapter.findFileLike(`%${fileName}`, domain);
        if (!fileRef) continue;
        const blobPath = resolveIosBlobPath(backupRoot, fileRef.fileID);
        if (blobPath && fs.existsSync(blobPath)) return true;
      }
      return false;
    } finally {
      adapter.close();
    }
  };
}
