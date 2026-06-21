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
import {
  iosManifestHasPhoneDb,
  resolveIosPhoneDbPath,
} from '../../handlers/ios/resolvePhoneDb';
import {
  readIosCalendar,
  readIosChats,
  readIosContacts,
  readIosMail,
  readIosMessages,
  readIosNotes,
  iosAvailableCategories,
} from '../../handlers/phone/ios/index';
import { readIosCallHistory } from '../../phone/calls/readers';
import { readIosVoicemail } from '../../phone/voicemail/readers';
import type { PhoneDbKey } from '../../handlers/types';
import type { IosKeybagSession } from '../../types';
import { getBackupSession } from '../../session';
import {
  discoverBrowserHistoryDbs,
  iosManifestHasBrowserHistory,
} from '../../phone/browserHistory/discovery';
import { readBrowserHistoryFromDb, mergeBrowserHistoryEntries } from '../../phone/browserHistory/readers';
import { PhoneDbUnavailableError, phoneDbKeyToCategory } from '../../phone/phoneDbErrors';
import { detectPhoneSchemasForPaths } from '../../phone/platform';
import {
  findCachedContactAvatar,
  readIosContactAvatar,
  writeContactAvatarCache,
} from '../../phone/contactAvatar';
import { createIosVoicemailAudioChecker } from '../../phone/voicemail/resolveAudio';
import { resolveIosVoicemailAudioPath } from '../../phone/voicemail/resolveAudio';
import { PhoneDbPathCache } from '../cache/phoneDbPathCache';
import type { PhoneBackupContext, PhoneBackupRepository } from '../interfaces/phoneBackupRepository';
import {
  backupMediaCounts,
  buildDeviceInfo,
  PHONE_DB_KEYS,
} from '../shared/capabilitiesHelpers';

export class BaseIosPhoneRepository implements PhoneBackupRepository {
  readonly platform: PhonePlatformId = 'ios';
  readonly handlerId: BackupHandlerId;

  private readonly cache = new PhoneDbPathCache();

  constructor(
    readonly location: ManagedLocation,
    private readonly index: PhotoIndex,
    handlerId: BackupHandlerId,
  ) {
    this.handlerId = handlerId;
  }

  async getCapabilities(ctx: PhoneBackupContext): Promise<PhoneBrowserCapabilities> {
    const cached = this.cache.getCapabilities();
    if (cached) return cached;

    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    const unavailable: PhoneCategoryIssue[] = [];
    const manifestKeys: Partial<Record<PhoneDbKey, boolean>> = {};

    const iosSession = getBackupSession(this.location.id) as IosKeybagSession | undefined;
    if (iosSession) {
      for (const key of PHONE_DB_KEYS) {
        if (key === 'browser-history') {
          manifestKeys[key] = iosManifestHasBrowserHistory(iosSession);
        } else {
          manifestKeys[key] = iosManifestHasPhoneDb(iosSession, key);
        }
      }
    }

    const browserHistoryDbs = await discoverBrowserHistoryDbs(this.location);
    if (browserHistoryDbs.length > 0) {
      paths['browser-history'] = browserHistoryDbs[0].dbPath;
    }

    if (
      manifestKeys['browser-history'] &&
      !paths['browser-history'] &&
      this.location.backupMeta?.encrypted
    ) {
      unavailable.push({
        category: 'browser-history',
        reason:
          'Safari history is present in the backup but requires a successful decrypt of the history database.',
      });
    }

    if (manifestKeys['call-history'] && !paths['call-history']) {
      unavailable.push({
        category: 'calls',
        reason:
          'Call history is listed in the backup but could not be read locally. Encrypted iOS backups require unlock; ensure CallHistory.storedata is downloaded if the folder is on cloud storage.',
      });
    }

    if (manifestKeys.voicemail && !paths.voicemail) {
      unavailable.push({
        category: 'voicemail',
        reason:
          'Voicemail metadata is listed in the backup but voicemail.db could not be read locally.',
      });
    }

    await Promise.all(
      PHONE_DB_KEYS.filter((key) => key !== 'browser-history').map(async (key) => {
        try {
          paths[key] = await this.resolveDbPath(key);
          if (manifestKeys[key] && !paths[key] && key !== 'mail') {
            unavailable.push({
              category: phoneDbKeyToCategory(key),
              reason: `${phoneDbKeyToCategory(key)} is listed in the backup but could not be read locally.`,
            });
          }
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
    const categories = iosAvailableCategories(paths, manifestKeys, indexHasMedia);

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

    const path = await resolveIosPhoneDbPath(this.location, key);
    this.cache.setPath(key, path);
    return path;
  }

  async listChats(search?: string): Promise<PhoneChatSummary[]> {
    const dbPath = await this.resolveDbPath('sms');
    if (!dbPath) return [];
    return readIosChats(dbPath, search);
  }

  async getMessages(query: PhoneMessagesQuery): Promise<PhoneMessagesResult> {
    const dbPath = await this.resolveDbPath('sms');
    if (!dbPath) return { messages: [], hasMore: false };

    const result = readIosMessages(dbPath, query);
    if (
      query.highlightMessageId == null ||
      query.beforeId != null ||
      result.messages.some((m: PhoneMessagesResult['messages'][number]) => m.id === query.highlightMessageId)
    ) {
      return result;
    }

    const limit = Math.min(query.limit ?? 50, 200);
    const anchored = readIosMessages(dbPath, {
      chatId: query.chatId,
      beforeId: query.highlightMessageId + 1,
      limit,
    });
    if (anchored.messages.some((m: PhoneMessagesResult['messages'][number]) => m.id === query.highlightMessageId)) {
      return anchored;
    }
    return result;
  }

  async listContacts(search?: string): Promise<PhoneContact[]> {
    const dbPath = await this.resolveDbPath('contacts');
    if (!dbPath) return [];
    return readIosContacts(dbPath, search);
  }

  async listCalendarEvents(query: PhoneCalendarQuery): Promise<PhoneCalendarEvent[]> {
    const dbPath = await this.resolveDbPath('calendar');
    if (!dbPath) return [];
    return readIosCalendar(dbPath, query);
  }

  async listNotes(search?: string): Promise<PhoneNote[]> {
    const dbPath = await this.resolveDbPath('notes');
    if (!dbPath) return [];
    return readIosNotes(dbPath, search);
  }

  async listMail(search?: string): Promise<PhoneEmail[]> {
    const dbPath = await this.resolveDbPath('mail');
    if (!dbPath) return [];
    return readIosMail(dbPath, search);
  }

  async listCalls(search?: string): Promise<PhoneCallEntry[]> {
    const dbPath = await this.resolveDbPath('call-history');
    if (!dbPath) return [];
    return readIosCallHistory(dbPath, search);
  }

  async listVoicemail(search?: string): Promise<PhoneVoicemailEntry[]> {
    const dbPath = await this.resolveDbPath('voicemail');
    if (!dbPath) return [];

    const session = getBackupSession(this.location.id) as IosKeybagSession | undefined;
    const checkAudio = createIosVoicemailAudioChecker(this.location);
    return readIosVoicemail(dbPath, search, {
      checkAudio,
      backupRoot: session?.backupRoot,
    });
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

  async resolveVoicemailAudio(entry: PhoneVoicemailEntry): Promise<string | null> {
    return resolveIosVoicemailAudioPath(this.location, entry);
  }

  async resolveContactAvatar(contactId: string): Promise<{ path: string; contentType: string } | null> {
    const cached = findCachedContactAvatar(this.location.id, contactId);
    if (cached) return cached;

    const dbPath = await this.resolveDbPath('contacts');
    if (!dbPath) return null;

    const blob = readIosContactAvatar(dbPath, contactId);
    if (!blob) return null;

    return writeContactAvatarCache(this.location.id, contactId, blob);
  }

  getContactNameIndexCache() {
    return this.cache;
  }

  invalidateCache(): void {
    this.cache.clear();
  }
}
