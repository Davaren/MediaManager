import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PhoneAppChatSummary,
  PhoneAppFilesResult,
  PhoneAppKind,
  PhoneAppMessagesQuery,
  PhoneAppMessagesResult,
  PhoneAppReaderKind,
  PhoneAppSummary,
  PhotoRecord,
} from '../../../../src/shared/types';
import { isBackupLocation } from '../detect';
import { getBackupSession, ensureBackupCacheDir, backupCacheDir } from '../session';
import { isAndroidAbFile } from '../detect';
import { createIosManifestAdapter } from '../ios/createManifestAdapter';
import type { IosKeybagSession, AndroidAbSession } from '../types';
import { decryptIosFileToCache } from '../ios/decrypt';
import {
  androidAppSummaries,
  androidAppsExtractDir,
  extractAbEntry,
  findAndroidAppTarPath,
  indexAbTarEntries,
  listAndroidAppFilesFromFolder,
  listAndroidAppFilesFromTarIndex,
  listAndroidAppsFromFolder,
  listAndroidAppsFromTarIndex,
  resolveAndroidAppFileOnDisk,
  type TarEntryIndex,
} from '../android/appData';
import {
  classifyAppKind,
  displayNameForApp,
  iosDomainForKind,
  parseIosBundleFromDomain,
} from './apps/registry';
import { readWhatsAppChats, readWhatsAppMessages, WHATSAPP_DB_CANDIDATES } from './apps/whatsapp';
import { readTelegramChats, readTelegramMessages, TELEGRAM_DB_CANDIDATES } from './apps/telegram';
import type { ManifestAdapter } from '../handlers/types';
import { backupPhotoId } from '../handlers/shared/backupPhotoId';

function assertBackupReady(location: ManagedLocation): void {
  if (!isBackupLocation(location.kind)) throw new Error('Not a phone backup location.');
  if (location.backupMeta?.locked) throw new Error('Backup is locked. Unlock it first.');
  if (!getBackupSession(location.id)) throw new Error('Backup session not initialized.');
}

const tarIndexCache = new Map<string, TarEntryIndex[]>();

async function getAndroidTarIndex(session: AndroidAbSession, locationId: string): Promise<TarEntryIndex[]> {
  if (!session.abPath || !isAndroidAbFile(session.abPath)) return [];
  const key = session.abPath.toLowerCase();
  let cached = tarIndexCache.get(key);
  if (cached) return cached;
  cached = await indexAbTarEntries(session.abPath, backupCacheDir(locationId), session.password);
  tarIndexCache.set(key, cached);
  return cached;
}

function iosAppSummaries(adapter: ManifestAdapter): PhoneAppSummary[] {
  return adapter.listAppSandboxes().map((sandbox) => {
    const kind = classifyAppKind(sandbox.bundleId);
    return {
      id: sandbox.bundleId,
      displayName: displayNameForApp(sandbox.bundleId, kind),
      kind,
      platform: 'ios',
      fileCount: sandbox.fileCount,
      iosDomain: sandbox.domain,
    };
  });
}

function findIosDomainForApp(apps: PhoneAppSummary[], appId: string): string | undefined {
  const direct = apps.find((a) => a.id === appId);
  if (direct?.iosDomain) return direct.iosDomain;
  return apps.find((a) => a.id.toLowerCase() === appId.toLowerCase())?.iosDomain;
}

async function resolveIosAppFile(
  session: IosKeybagSession,
  location: ManagedLocation,
  domain: string,
  relativePath: string,
): Promise<string> {
  const adapter = createIosManifestAdapter(session);
  try {
    const hit = adapter.findFile(relativePath, domain);
    if (!hit) throw new Error('App file not found in backup manifest.');

    const ext = path.extname(relativePath).toLowerCase() || '.bin';
    const cached = path.join(ensureBackupCacheDir(location.id), `${hit.fileID}${ext}`);
    if (fs.existsSync(cached)) return cached;

    const photo: PhotoRecord = {
      id: backupPhotoId(session.handlerId, location.id, hit.fileID),
      path: '',
      locationId: location.id,
      name: path.basename(relativePath),
      ext,
      kind: 'photo',
      size: 0,
      mtimeMs: Date.now(),
      backupRef: {
        fileID: hit.fileID,
        relativePath,
        domain,
        fileBlob: hit.fileBlob,
        protectionClass: hit.protectionClass,
        wrappedKeyB64: hit.wrappedKeyB64,
      },
    };

    return decryptIosFileToCache(session, location.id, photo);
  } finally {
    adapter.close();
  }
}

function findDbCandidate(allFiles: string[], candidates: string[]): string | null {
  for (const candidate of candidates) {
    const base = candidate.split('/').pop()!;
    for (const file of allFiles) {
      if (file === candidate || file.endsWith(`/${candidate}`) || file.endsWith(`/${base}`)) {
        return file;
      }
    }
  }
  return null;
}

export class AppDataService {
  async listApps(location: ManagedLocation): Promise<PhoneAppSummary[]> {
    assertBackupReady(location);
    const session = getBackupSession(location.id);
    if (!session) return [];

    if (session.type === 'ios') {
      const adapter = createIosManifestAdapter(session);
      try {
        return iosAppSummaries(adapter);
      } finally {
        adapter.close();
      }
    }

    if (session.type === 'android') {
      const androidSession = session as AndroidAbSession;
      if (androidSession.abPath && isAndroidAbFile(androidSession.abPath)) {
        const index = await getAndroidTarIndex(androidSession, location.id);
        return androidAppSummaries(listAndroidAppsFromTarIndex(index));
      }
      return androidAppSummaries(listAndroidAppsFromFolder(androidSession.extractDir));
    }

    return [];
  }

  async listAppFiles(
    location: ManagedLocation,
    appId: string,
    pathPrefix = '',
    opts: { limit?: number; offset?: number } = {},
  ): Promise<PhoneAppFilesResult> {
    assertBackupReady(location);
    const session = getBackupSession(location.id);
    if (!session) return { entries: [], hasMore: false };

    if (session.type === 'ios') {
      const apps = await this.listApps(location);
      const domain = findIosDomainForApp(apps, appId);
      if (!domain) return { entries: [], hasMore: false };

      const adapter = createIosManifestAdapter(session);
      try {
        return adapter.listFilesInDomain(domain, pathPrefix, opts);
      } finally {
        adapter.close();
      }
    }

    if (session.type === 'android') {
      const androidSession = session as AndroidAbSession;
      if (androidSession.abPath && isAndroidAbFile(androidSession.abPath)) {
        const index = await getAndroidTarIndex(androidSession, location.id);
        return listAndroidAppFilesFromTarIndex(index, appId, pathPrefix, opts);
      }
      return listAndroidAppFilesFromFolder(androidSession.extractDir, appId, pathPrefix, opts);
    }

    return { entries: [], hasMore: false };
  }

  async resolveAppFile(
    location: ManagedLocation,
    appId: string,
    relativePath: string,
  ): Promise<string> {
    assertBackupReady(location);
    const session = getBackupSession(location.id);
    if (!session) throw new Error('Backup session not initialized.');

    const rel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');

    if (session.type === 'ios') {
      const apps = await this.listApps(location);
      const domain = findIosDomainForApp(apps, appId);
      if (!domain) throw new Error('App not found.');
      return resolveIosAppFile(session, location, domain, rel);
    }

    if (session.type === 'android') {
      const androidSession = session as AndroidAbSession;
      const dest = path.join(androidAppsExtractDir(androidSession.extractDir, appId), rel);
      if (fs.existsSync(dest)) return dest;

      if (androidSession.abPath && isAndroidAbFile(androidSession.abPath)) {
        const index = await getAndroidTarIndex(androidSession, location.id);
        const tarPath = findAndroidAppTarPath(index, appId, rel);
        if (!tarPath) throw new Error('App file not found in backup.');
        await extractAbEntry(androidSession.abPath, tarPath, dest, androidSession.password);
        return dest;
      }

      return resolveAndroidAppFileOnDisk(androidSession.extractDir, appId, rel);
    }

    throw new Error('App files not supported for this backup type.');
  }

  async resolveAppDb(location: ManagedLocation, kind: PhoneAppReaderKind): Promise<string | null> {
    const candidates = kind === 'whatsapp' ? WHATSAPP_DB_CANDIDATES : TELEGRAM_DB_CANDIDATES;
    const session = getBackupSession(location.id);
    if (!session) return null;

    if (session.type === 'ios') {
      const apps = await this.listApps(location);
      const domains = apps.map((a) => a.iosDomain).filter(Boolean) as string[];
      const domain =
        iosDomainForKind(kind, domains) ??
        domains.find((d) => {
          const bundle = parseIosBundleFromDomain(d).toLowerCase();
          return kind === 'whatsapp'
            ? bundle.includes('whatsapp')
            : bundle.includes('telegram') || bundle.includes('telegra');
        });
      if (!domain) return null;

      const adapter = createIosManifestAdapter(session);
      try {
        for (const candidate of candidates) {
          const hit = adapter.findFile(candidate, domain) ?? adapter.findFileLike(`%${candidate}`, domain);
          if (!hit) continue;
          return resolveIosAppFile(session, location, domain, hit.relativePath);
        }
      } finally {
        adapter.close();
      }
      return null;
    }

    if (session.type === 'android') {
      const apps = await this.listApps(location);
      const app = apps.find((a) => a.kind === kind);
      if (!app) return null;

      const allFiles: string[] = [];
      const walk = async (prefix: string): Promise<void> => {
        const page = await this.listAppFiles(location, app.id, prefix, { limit: 500, offset: 0 });
        for (const entry of page.entries) {
          if (entry.isDirectory) {
            await walk(entry.relativePath);
          } else {
            allFiles.push(entry.relativePath);
          }
        }
      };
      await walk('');

      const rel = findDbCandidate(allFiles, candidates);
      if (!rel) return null;
      return this.resolveAppFile(location, app.id, rel);
    }

    return null;
  }

  async listAppChats(
    location: ManagedLocation,
    kind: PhoneAppReaderKind,
    search?: string,
  ): Promise<PhoneAppChatSummary[]> {
    const dbPath = await this.resolveAppDb(location, kind);
    if (!dbPath) return [];
    if (kind === 'whatsapp') return readWhatsAppChats(dbPath, search);
    return readTelegramChats(dbPath, search);
  }

  async getAppMessages(
    location: ManagedLocation,
    kind: PhoneAppReaderKind,
    query: PhoneAppMessagesQuery,
  ): Promise<PhoneAppMessagesResult> {
    const dbPath = await this.resolveAppDb(location, kind);
    if (!dbPath) return { messages: [], hasMore: false };
    if (kind === 'whatsapp') return readWhatsAppMessages(dbPath, query);
    return readTelegramMessages(dbPath, query);
  }

  hasAppsCategory(apps: PhoneAppSummary[]): boolean {
    return apps.length > 0;
  }

  appKindForId(apps: PhoneAppSummary[], appId: string): PhoneAppKind {
    return apps.find((a) => a.id === appId)?.kind ?? 'generic';
  }
}
