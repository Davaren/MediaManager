import * as fs from 'fs';
import * as path from 'path';
import type { PhotoRecord, BackupRef } from '../../../../src/shared/types';
import type { IosKeybagSession } from '../types';
import { getFileEncryptionInfo, loadIosManifest, resolveIosBlobPath } from './manifest';
import { readMdbackupData, resolveMdbackupBlobPath } from './mdbackup';
import { ensureBackupCacheDir } from '../session';

function getMbdbEncryptionInfo(
  backupRef: BackupRef,
): { protectionClass: number; wrappedKey: Buffer } | null {
  if (backupRef.protectionClass === undefined || !backupRef.wrappedKeyB64) return null;
  return {
    protectionClass: backupRef.protectionClass,
    wrappedKey: Buffer.from(backupRef.wrappedKeyB64, 'base64'),
  };
}

function cachePathForFile(locationId: string, fileID: string, ext: string): string {
  const cacheDir = ensureBackupCacheDir(locationId);
  const safeExt = ext || '.bin';
  return path.join(cacheDir, `${fileID}${safeExt}`);
}

export async function decryptIosFileToCache(
  session: IosKeybagSession,
  locationId: string,
  photo: PhotoRecord,
): Promise<string> {
  if (!photo.backupRef) throw new Error('Missing backup reference');
  const { fileID, relativePath } = photo.backupRef;
  const ext = path.extname(relativePath).toLowerCase() || path.extname(photo.name).toLowerCase();
  const cached = cachePathForFile(locationId, fileID, ext);
  if (fs.existsSync(cached)) return cached;

  const blobPath =
    session.manifestFormat === 'mdbackup'
      ? resolveMdbackupBlobPath(session.backupRoot, fileID)
      : resolveIosBlobPath(session.backupRoot, fileID);
  if (!blobPath) throw new Error(`Backup blob not found for ${fileID}`);

  // .mdbackup wrappers always store plaintext file bytes in the plist Data field.
  if (session.manifestFormat === 'mdbackup' || blobPath.toLowerCase().endsWith('.mdbackup')) {
    fs.mkdirSync(path.dirname(cached), { recursive: true });
    const data = readMdbackupData(session.backupRoot, fileID);
    if (!data) throw new Error(`Could not read mdbackup data for ${fileID}`);
    fs.writeFileSync(cached, data);
    return cached;
  }

  if (!session.encrypted || !session.keybag) {
    fs.mkdirSync(path.dirname(cached), { recursive: true });
    fs.copyFileSync(blobPath, cached);
    return cached;
  }

  let data = fs.readFileSync(blobPath);
  let enc = getMbdbEncryptionInfo(photo.backupRef);
  if (!enc) {
    enc = getFileEncryptionInfo(photo.backupRef.fileBlob ?? null);
  }

  if (!enc && session.manifestFormat === 'db' && session.keybag) {
    const manifest = loadIosManifest(session.backupRoot, session.keybag);
    try {
      const row = manifest.manifestDb
        .prepare('SELECT file FROM Files WHERE fileID = ?')
        .get(fileID) as { file: Buffer | null } | undefined;
      enc = getFileEncryptionInfo(row?.file ?? null);
    } finally {
      manifest.manifestDb.close();
    }
  }

  if (!enc) throw new Error('No encryption metadata for file');
  data = Buffer.from(session.keybag.decryptFile(data, enc.wrappedKey, enc.protectionClass, photo.size));

  fs.mkdirSync(path.dirname(cached), { recursive: true });
  fs.writeFileSync(cached, data);
  return cached;
}
