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
  listMbdbAppSandboxes,
  listMbdbFilesInDomain,
  queryManifestAppSandboxes,
  queryManifestFilesInDomain,
  listMdinfoAppSandboxes,
  listMdinfoFilesInDomain,
  listMdbackupAppSandboxes,
  listMdbackupFilesInDomain,
} from '../../ios/appManifest';
import {
  findMbdbFile,
  findMbdbFileLike,
  findMbdbMailFile,
  mbdbFileId,
  queryMbdbMedia,
} from '../../ios/mbdb';
import {
  findMdinfoFile,
  findMdinfoFileLike,
  findMdinfoMailFile,
  queryMdinfoMedia,
  resolveMdinfoBlobPath,
} from '../../ios/mdinfo';
import {
  findMdbackupFile,
  findMdbackupFileLike,
  findMdbackupMailFile,
  queryMdbackupMedia,
  resolveMdbackupBlobPath,
} from '../../ios/mdbackup';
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
    listAppSandboxes() {
      return queryManifestAppSandboxes(manifestDb);
    },
    listFilesInDomain(domain, pathPrefix, opts) {
      return queryManifestFilesInDomain(manifestDb, domain, pathPrefix, opts);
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
    findFileLike(pathPattern: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMbdbFileLike(mbdbPath, pathPattern, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
        protectionClass: rec.protectionClass,
        wrappedKeyB64: rec.wrappedKey?.toString('base64'),
      };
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
    listAppSandboxes() {
      return listMbdbAppSandboxes(mbdbPath);
    },
    listFilesInDomain(domain, pathPrefix, opts) {
      return listMbdbFilesInDomain(mbdbPath, domain, pathPrefix, opts);
    },
    close(): void {},
  };
}

export function createManifestMdinfoAdapter(session: IosKeybagSession): ManifestAdapter {
  const backupRoot = session.manifestMdinfoRoot ?? session.backupRoot;

  return {
    queryMedia(): MediaEntry[] {
      return queryMdinfoMedia(backupRoot).map((entry) => ({
        fileID: entry.fileID,
        relativePath: entry.relativePath,
        domain: entry.domain,
        source: entry.source,
        mbdbMeta: entry.mbdbMeta,
      }));
    },
    findFile(relativePath: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMdinfoFile(backupRoot, relativePath, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath,
        fileBlob: null,
      };
    },
    findFileLike(pathPattern: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMdinfoFileLike(backupRoot, pathPattern, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
      };
    },
    findMailDb(): ManifestFileRef | null {
      const rec = findMdinfoMailFile(backupRoot);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
      };
    },
    resolveBlobPath(fileID: string): string | null {
      return resolveMdinfoBlobPath(backupRoot, fileID) ?? resolveIosBlobPath(session.backupRoot, fileID);
    },
    listAppSandboxes() {
      return listMdinfoAppSandboxes(backupRoot);
    },
    listFilesInDomain(domain, pathPrefix, opts) {
      return listMdinfoFilesInDomain(backupRoot, domain, pathPrefix, opts);
    },
    close(): void {},
  };
}

export function createManifestMdbackupAdapter(session: IosKeybagSession): ManifestAdapter {
  const backupRoot = session.manifestMdbackupRoot ?? session.backupRoot;

  return {
    queryMedia(): MediaEntry[] {
      return queryMdbackupMedia(backupRoot).map((entry) => ({
        fileID: entry.fileID,
        relativePath: entry.relativePath,
        domain: entry.domain,
        source: entry.source,
        mbdbMeta: entry.mbdbMeta,
      }));
    },
    findFile(relativePath: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMdbackupFile(backupRoot, relativePath, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath,
        fileBlob: null,
      };
    },
    findFileLike(pathPattern: string, domain = 'HomeDomain'): ManifestFileRef | null {
      const rec = findMdbackupFileLike(backupRoot, pathPattern, domain);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
      };
    },
    findMailDb(): ManifestFileRef | null {
      const rec = findMdbackupMailFile(backupRoot);
      if (!rec) return null;
      return {
        fileID: rec.fileID,
        relativePath: rec.relativePath,
        fileBlob: null,
      };
    },
    resolveBlobPath(fileID: string): string | null {
      return resolveMdbackupBlobPath(backupRoot, fileID);
    },
    listAppSandboxes() {
      return listMdbackupAppSandboxes(backupRoot);
    },
    listFilesInDomain(domain, pathPrefix, opts) {
      return listMdbackupFilesInDomain(backupRoot, domain, pathPrefix, opts);
    },
    close(): void {},
  };
}

export { IOS_DB_CANDIDATES, iosDbCandidatePaths, type IosPhoneDbKey } from '../../phone/dbPaths/ios';
export type { DbPathCandidate } from '../../phone/dbPaths/types';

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
