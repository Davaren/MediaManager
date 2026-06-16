import * as fs from 'fs';
import * as path from 'path';
import type { IosKeybagSession } from '../../types';
import { loadIosManifest, resolveIosBlobPath } from '../../ios/manifest';
import {
  findManifestFile,
  findManifestFileLike,
  findManifestMailDb,
  queryManifestMedia,
} from '../../ios/mediaQuery';
import {
  findMbdbFile,
  findMbdbMailFile,
  mbdbFileId,
  queryMbdbMedia,
} from '../../ios/mbdb';
import type { ManifestAdapter, ManifestFileRef, MediaEntry } from '../types';

export function createManifestDbAdapter(session: IosKeybagSession): ManifestAdapter {
  const info = loadIosManifest(session.backupRoot, session.keybag);
  const manifestDb = info.manifestDb;

  return {
    queryMedia(): MediaEntry[] {
      return queryManifestMedia(manifestDb);
    },
    findFile(relativePath: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const hit = findManifestFile(manifestDb, relativePath, domain);
      if (!hit) return null;
      return { fileID: hit.fileID, relativePath, fileBlob: hit.fileBlob };
    },
    findFileLike(pathPattern: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const hit = findManifestFileLike(manifestDb, pathPattern, domain);
      if (!hit) return null;
      return { fileID: hit.fileID, relativePath: hit.relativePath, fileBlob: hit.fileBlob };
    },
    findMailDb(): ManifestFileRef | null {
      const hit = findManifestMailDb(manifestDb);
      if (!hit) return null;
      return { fileID: hit.fileID, relativePath: hit.relativePath, fileBlob: hit.fileBlob };
    },
    resolveBlobPath(fileID: string): string | null {
      return resolveIosBlobPath(session.backupRoot, fileID);
    },
    close(): void {
      manifestDb.close();
    },
  };
}

export function createManifestMbdbAdapter(session: IosKeybagSession): ManifestAdapter {
  const mbdbPath = session.manifestMbdbPath!;

  return {
    queryMedia(): MediaEntry[] {
      return queryMbdbMedia(mbdbPath).map((entry) => ({
        fileID: entry.fileID,
        relativePath: entry.relativePath,
        domain: entry.domain,
        source: entry.source,
        mbdbMeta: entry.mbdbMeta,
      }));
    },
    findFile(relativePath: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMbdbFile(mbdbPath, relativePath, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath,
        fileBlob: null,
        protectionClass: rec.protectionClass,
        wrappedKeyB64: rec.wrappedKey?.toString('base64'),
      };
    },
    findFileLike(): ManifestFileRef | null {
      return null;
    },
    findMailDb(): ManifestFileRef | null {
      const rec = findMbdbMailFile(mbdbPath);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
        protectionClass: rec.protectionClass,
        wrappedKeyB64: rec.wrappedKey?.toString('base64'),
      };
    },
    resolveBlobPath(fileID: string): string | null {
      return resolveIosBlobPath(session.backupRoot, fileID);
    },
    close(): void {},
  };
}

export const IOS_DB_CANDIDATES = {
  sms: ['Library/SMS/sms.db'],
  contacts: [
    'Library/AddressBook/AddressBook.sqlitedb',
    'Library/AddressBook/AddressBook-v22.abcddb',
  ],
  calendar: ['Library/Calendar/Calendar.sqlitedb'],
  notes: ['Library/Notes/notes.sqlite', 'Library/Notes/NoteStore.sqlite', '%NoteStore.sqlite'],
  mail: [
    'Library/Mail/Envelope Index',
    'Library/Mail/V2/MailData/Envelope Index',
    'Library/Mail/V3/MailData/Envelope Index',
    'Library/Mail/V4/MailData/Envelope Index',
    'Library/Mail/V5/MailData/Envelope Index',
    'Library/Mail/V6/MailData/Envelope Index',
    'Library/Mail/V7/MailData/Envelope Index',
    '%Envelope Index',
  ],
} as const;

export type IosPhoneDbKey = keyof typeof IOS_DB_CANDIDATES;

export function findCachedPhoneDbPath(
  cacheDir: string,
  relativePath: string,
  domain = 'HomeDomain',
): string | null {
  const ext = path.extname(relativePath).toLowerCase() || '.db';
  const fileID = mbdbFileId(domain, relativePath);
  const cached = path.join(cacheDir, `${fileID}${ext}`);
  return fs.existsSync(cached) ? cached : null;
}
