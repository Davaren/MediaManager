import type {
  BackupHandlerId,
  ManagedLocation,
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCallEntry,
  PhoneCategoryIssue,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhonePlatformId,
  PhoneVoicemailEntry,
} from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { findAndroidPhoneDb } from '../../android/scanAndroidBackup';
import {
  readAndroidCalendar,
  readAndroidChats,
  readAndroidContacts,
  readAndroidMail,
  readAndroidMessages,
  readAndroidNotes,
  androidAvailableCategories,
} from '../../handlers/phone/android/index';
import { readAndroidCallHistory } from '../../phone/calls/readers';
import { readAndroidVoicemail } from '../../phone/voicemail/readers';
import type { PhoneDbKey } from '../../handlers/types';
import type { AndroidAbSession } from '../../types';
import { getBackupSession } from '../../session';
import {
  discoverBrowserHistoryDbs,
  androidHasBrowserHistory,
} from '../../phone/browserHistory/discovery';
import { readBrowserHistoryFromDb, mergeBrowserHistoryEntries } from '../../phone/browserHistory/readers';
import { PhoneDbUnavailableError, phoneDbKeyToCategory } from '../../phone/phoneDbErrors';
import { detectPhoneSchemasForPaths } from '../../phone/platform';
import { PhoneDbPathCache } from '../cache/phoneDbPathCache';
import type { PhoneBackupContext, PhoneBackupRepository } from '../interfaces/phoneBackupRepository';
import {
  backupMediaCounts,
  buildDeviceInfo,
  PHONE_DB_KEYS,
} from '../shared/capabilitiesHelpers';

export class BaseAndroidPhoneRepository implements PhoneBackupRepository {
  readonly platform: PhonePlatformId = 'android';

  private readonly cache = new PhoneDbPathCache();

  constructor(
    readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
    readonly handlerId: BackupHandlerId,
  ) {}

  private getSession(): AndroidAbSession | undefined {
    return getBackupSession(this.location.id) as AndroidAbSession | undefined;
  }

  async getCapabilities(ctx: PhoneBackupContext): Promise<PhoneBrowserCapabilities> {
    const cached = this.cache.getCapabilities();
    if (cached) return cached;

    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    const unavailable: PhoneCategoryIssue[] = [];
    const manifestKeys: Partial<Record<PhoneDbKey, boolean>> = {};

    const browserHistoryDbs = await discoverBrowserHistoryDbs(this.location);
    if (browserHistoryDbs.length > 0) {
      paths['browser-history'] = browserHistoryDbs[0].dbPath;
    } else {
      const androidSession = this.getSession();
      if (androidSession && androidHasBrowserHistory(androidSession.extractDir)) {
        manifestKeys['browser-history'] = true;
      }
    }

    await Promise.all(
      PHONE_DB_KEYS.filter((key) => key !== 'browser-history').map(async (key) => {
        try {
          paths[key] = await this.resolveDbPath(key);
        } catch (err) {
          if (err instanceof PhoneDbUnavailableError) {
            unavailable.push({
              category: phoneDbKeyToCategory(key),
              reason: err.message,
            });
            paths[key] = null;
          } else {
            throw err;
          }
        }
      }),
    );

    const indexHasMedia = backupMediaCounts(ctx.index, this.location.id);
    const categories = androidAvailableCategories(paths, indexHasMedia);

    const storedSchemas = this.location.backupMeta?.phoneSchemas;
    const detectedSchemas =
      storedSchemas && Object.keys(storedSchemas).length > 0
        ? storedSchemas
        : detectPhoneSchemasForPaths(this.platform, paths);

    const sessionNow = getBackupSession(this.location.id);

    const capabilities: PhoneBrowserCapabilities = {
      categories,
      platform: this.platform,
      handlerId: sessionNow?.handlerId ?? this.location.backupMeta?.handlerId,
      device: buildDeviceInfo(this.location),
      schemas: Object.keys(detectedSchemas).length > 0 ? detectedSchemas : undefined,
      unavailable: unavailable.length > 0 ? unavailable : undefined,
    };

    this.cache.setCapabilities(capabilities);
    return capabilities;
  }

  async resolveDbPath(key: PhoneDbKey): Promise<string | null> {
    const cached = this.cache.getPath(key);
    if (cached !== undefined) return cached;

    const session = this.getSession();
    if (!session) {
      this.cache.setPath(key, null);
      return null;
    }

    const dbPath = findAndroidPhoneDb(session.extractDir, key, session.abVersion);
    this.cache.setPath(key, dbPath);
    return dbPath;
  }

  async listChats(search?: string): Promise<PhoneChatSummary[]> {
    const dbPath = await this.resolveDbPath('sms');
    if (!dbPath) return [];
    return readAndroidChats(dbPath, search);
  }

  async getMessages(query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    const dbPath = await this.resolveDbPath('sms');
    if (!dbPath) return { messages: [], hasMore: false };
    return readAndroidMessages(dbPath, query);
  }

  async listContacts(search?: string): Promise<PhoneContact[]> {
    const dbPath = await this.resolveDbPath('contacts');
    if (!dbPath) return [];
    return readAndroidContacts(dbPath, search);
  }

  async listCalendarEvents(query: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]> {
    const dbPath = await this.resolveDbPath('calendar');
    if (!dbPath) return [];
    return readAndroidCalendar(dbPath, query);
  }

  async listNotes(search?: string): Promise<PhoneNote[]> {
    const dbPath = await this.resolveDbPath('notes');
    if (!dbPath) return [];
    return readAndroidNotes(dbPath, search);
  }

  async listMail(search?: string): Promise<PhoneEmail[]> {
    const dbPath = await this.resolveDbPath('mail');
    if (!dbPath) return [];
    return readAndroidMail(dbPath, search);
  }

  async listCalls(search?: string): Promise<PhoneCallEntry[]> {
    const dbPath = await this.resolveDbPath('call-history');
    if (!dbPath) return [];
    return readAndroidCallHistory(dbPath, search);
  }

  async listVoicemail(search?: string): Promise<PhoneVoicemailEntry[]> {
    const dbPath = await this.resolveDbPath('voicemail');
    if (!dbPath) return [];
    return readAndroidVoicemail(dbPath, search);
  }

  async listBrowserHistory(search?: string): Promise<PhoneBrowserHistoryEntry[]> {
    const refs = await discoverBrowserHistoryDbs(this.location);
    if (refs.length === 0) return [];

    const batches: PhoneBrowserHistoryEntry[][] = [];
    for (const ref of refs) {
      const entries = readBrowserHistoryFromDb(ref.dbPath, ref.relativePath, search);
      if (entries.length > 0) batches.push(entries);
    }

    return mergeBrowserHistoryEntries(batches.flat(), search);
  }

  getContactNameIndexCache() {
    return this.cache;
  }

  invalidateCache(): void {
    this.cache.clear();
  }
}
