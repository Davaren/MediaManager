import type { ManagedLocation } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { isBackupLocation } from '../detect';
import { getBackupSession } from '../session';
import { getHandlerForLocation, getHandlerForSession } from '../handlers/registry';
import type { PhoneDbKey } from '../handlers/types';
import {
  buildContactNameIndex,
  contactHandleKeys,
  handleMatchesContactKeys,
  resolveHandleToName,
  resolvePartyLabel,
  type ContactNameIndex,
} from '../phone/contactLookup';
import {
  findCachedContactAvatar,
  readIosContactAvatar,
  writeContactAvatarCache,
} from '../phone/contactAvatar';
import type {
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCategoryIssue,
  PhoneChatSummary,
  PhoneCallEntry,
  PhoneContact,
  PhoneContactMediaResult,
  PhoneEmail,
  PhoneMessage,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhonePlatformId,
  PhoneVoicemailEntry,
} from '../../../../src/shared/types';
import type { IosKeybagSession } from '../types';
import { readIosVoicemail } from './voicemail/readers';
import { createIosVoicemailAudioChecker } from './voicemail/resolveAudio';
import { IosAttachmentPhotoResolver } from './attachmentPhotos';
import { AndroidAttachmentPhotoResolver } from './androidAttachmentPhotos';
import { PhoneDbUnavailableError, phoneDbKeyToCategory } from './phoneDbErrors';
import { iosManifestHasPhoneDb } from '../handlers/ios/resolvePhoneDb';
import {
  discoverBrowserHistoryDbs,
  iosManifestHasBrowserHistory,
  androidHasBrowserHistory,
} from './browserHistory/discovery';
import { mergeBrowserHistoryEntries } from './browserHistory/readers';
import { detectPhoneSchemasForPaths } from './platform';
import { backupDisplayName } from '../backupLocationLabel';
import { guessMediaContentType } from '../../mediaServe';
import type { IosKeybagSession } from '../types';

function assertBackupReady(location: ManagedLocation): void {
  if (!isBackupLocation(location.kind)) throw new Error('Not a phone backup location.');
  if (location.backupMeta?.locked) throw new Error('Backup is locked. Unlock it first.');
  if (!getBackupSession(location.id)) throw new Error('Backup session not initialized.');
}

function getHandler(location: ManagedLocation) {
  const session = getBackupSession(location.id);
  if (session) return getHandlerForSession(session);
  const handler = getHandlerForLocation(location);
  if (!handler) throw new Error('No backup handler for this location.');
  return handler;
}

function backupMediaCounts(index: PhotoIndex, locationId: string): {
  mail: boolean;
  music: boolean;
  camera: boolean;
} {
  let music = false;
  let camera = false;
  index.forEachByLocation(locationId, (photo) => {
    const source = photo.backupRef?.source;
    if (source === 'music') music = true;
    if (source === 'camera') camera = true;
  });
  return { mail: false, music, camera };
}

function parseLastBackupMs(lastBackupDate?: string): number | undefined {
  if (!lastBackupDate) return undefined;
  const ms = Date.parse(lastBackupDate);
  return Number.isFinite(ms) ? ms : undefined;
}

function collectContactMediaPhotoIds(
  index: PhotoIndex,
  locationId: string,
  contact: PhoneContact,
): string[] {
  const keys = contactHandleKeys(contact);
  if (keys.size === 0) return [];

  const matches: { id: string; dateMs: number }[] = [];
  index.forEachByLocation(locationId, (photo) => {
    if (photo.backupRef?.source !== 'messages') return;
    const ctx = photo.backupRef.messageContext;
    if (!handleMatchesContactKeys(ctx?.handle, keys)) return;
    matches.push({ id: photo.id, dateMs: ctx?.dateMs ?? 0 });
  });

  matches.sort((a, b) => b.dateMs - a.dateMs);
  const seen = new Set<string>();
  const photoIds: string[] = [];
  for (const match of matches) {
    if (seen.has(match.id)) continue;
    seen.add(match.id);
    photoIds.push(match.id);
  }
  return photoIds;
}

export class PhoneBrowserService {
  constructor(private index: PhotoIndex) {}

  async getCapabilities(location: ManagedLocation): Promise<PhoneBrowserCapabilities> {
    const session = getBackupSession(location.id);
    if (!session) {
      const handler = getHandlerForLocation(location);
      if (handler) {
        try {
          await handler.ensureSession(location);
        } catch {
          // keep original assert error below
        }
      }
    }
    assertBackupReady(location);
    const handler = getHandler(location);
  const platform: PhonePlatformId =
    location.kind === 'android-backup' || location.kind === 'smart-switch-backup'
      ? 'android'
      : 'ios';
  const keys: PhoneDbKey[] = [
    'sms',
    'contacts',
    'calendar',
    'notes',
    'mail',
    'call-history',
    'voicemail',
    'browser-history',
  ];
    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    const unavailable: PhoneCategoryIssue[] = [];
    const manifestKeys: Partial<Record<PhoneDbKey, boolean>> = {};

    if (location.kind === 'ios-backup') {
      const iosSession = getBackupSession(location.id) as IosKeybagSession | undefined;
      if (iosSession) {
        for (const key of keys) {
          if (key === 'browser-history') {
            manifestKeys[key] = iosManifestHasBrowserHistory(iosSession);
          } else {
            manifestKeys[key] = iosManifestHasPhoneDb(iosSession, key);
          }
        }
        if (manifestKeys.mail && !paths.mail) {
          // mail may exist in manifest but fail wildcard on mbdb
        }
        if (iosSession.handlerId === 'ios-manifest-mbdb' && manifestKeys.notes) {
          unavailable.push({
            category: 'notes',
            reason: 'Notes database path lookup is limited on legacy MBDB backups.',
          });
        }
      }
    }

    const browserHistoryDbs = await handler.discoverBrowserHistoryDbs(location);
    if (browserHistoryDbs.length > 0) {
      paths['browser-history'] = browserHistoryDbs[0].dbPath;
    } else if (location.kind === 'android-backup') {
      const androidSession = getBackupSession(location.id);
      if (androidSession && androidSession.type === 'android' && androidHasBrowserHistory(androidSession.extractDir)) {
        manifestKeys['browser-history'] = true;
      }
    }

    if (
      manifestKeys['browser-history'] &&
      !paths['browser-history'] &&
      location.kind === 'ios-backup' &&
      location.backupMeta?.encrypted
    ) {
      unavailable.push({
        category: 'browser-history',
        reason: 'Safari history is present in the backup but requires a successful decrypt of the history database.',
      });
    }

    if (
      manifestKeys['call-history'] &&
      !paths['call-history'] &&
      location.kind === 'ios-backup'
    ) {
      unavailable.push({
        category: 'calls',
        reason:
          'Call history is listed in the backup but could not be read locally. Encrypted iOS backups require unlock; ensure CallHistory.storedata is downloaded if the folder is on cloud storage.',
      });
    }

    if (manifestKeys.voicemail && !paths.voicemail && location.kind === 'ios-backup') {
      unavailable.push({
        category: 'voicemail',
        reason:
          'Voicemail metadata is listed in the backup but voicemail.db could not be read locally.',
      });
    }

    await Promise.all(
      keys.filter((key) => key !== 'browser-history').map(async (key) => {
        try {
          paths[key] = await handler.resolvePhoneDb(location, key);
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

    const indexHasMedia = backupMediaCounts(this.index, location.id);
    const categories =
      location.kind === 'ios-backup'
        ? handler.availablePhoneCategories(paths, manifestKeys, indexHasMedia)
        : handler.availablePhoneCategories(paths, manifestKeys, indexHasMedia);

    const storedSchemas = location.backupMeta?.phoneSchemas;
    const detectedSchemas =
      storedSchemas && Object.keys(storedSchemas).length > 0
        ? storedSchemas
        : detectPhoneSchemasForPaths(platform, paths);

    const sessionNow = getBackupSession(location.id);

    return {
      categories,
      platform,
      handlerId: sessionNow?.handlerId ?? location.backupMeta?.handlerId,
      device: {
        name: location.backupMeta?.deviceName ?? location.label,
        ownerName: location.backupMeta?.ownerName,
        osVersion: location.backupMeta?.productVersion,
        lastBackupDate: parseLastBackupMs(location.backupMeta?.lastBackupDate),
      },
      schemas: Object.keys(detectedSchemas).length > 0 ? detectedSchemas : undefined,
      unavailable: unavailable.length > 0 ? unavailable : undefined,
    };
  }

  private async loadContactNameIndex(location: ManagedLocation): Promise<ContactNameIndex> {
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'contacts');
    if (!dbPath) return new Map();
    const contacts = handler.readContacts(dbPath);
    return buildContactNameIndex(contacts);
  }

  private applyContactNamesToChats(
    chats: PhoneChatSummary[],
    index: ContactNameIndex,
  ): PhoneChatSummary[] {
    if (index.size === 0) return chats;
    return chats.map((chat) => ({
      ...chat,
      title: resolvePartyLabel(chat.title, index),
    }));
  }

  private applyContactNamesToMessages(
    messages: PhoneMessage[],
    index: ContactNameIndex,
  ): PhoneMessage[] {
    if (index.size === 0) return messages;
    return messages.map((msg) => {
      if (!msg.handle || msg.isFromMe) return msg;
      const partyName = resolveHandleToName(msg.handle, index);
      return partyName ? { ...msg, partyName } : msg;
    });
  }

  async listChats(location: ManagedLocation, search?: string): Promise<PhoneChatSummary[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'sms');
    if (!dbPath) return [];
    const [contactIndex, messageMatches, allChats] = await Promise.all([
      this.loadContactNameIndex(location),
      Promise.resolve(handler.readChats(dbPath, search)),
      Promise.resolve(search?.trim() ? handler.readChats(dbPath) : []),
    ]);

    const merged = new Map<number, PhoneChatSummary>();
    for (const chat of messageMatches) merged.set(chat.id, chat);

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      for (const chat of this.applyContactNamesToChats(allChats, contactIndex)) {
        if (chat.title.toLowerCase().includes(q)) {
          merged.set(chat.id, chat);
        }
      }
    }

    return this.applyContactNamesToChats([...merged.values()], contactIndex);
  }

  async getMessages(
    location: ManagedLocation,
    query: PhoneMessagesQuery,
  ): Promise<PhoneMessagesResult> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'sms');
    if (!dbPath) return { messages: [], hasMore: false };
    const [result, contactIndex] = await Promise.all([
      Promise.resolve(this.loadMessagesForQuery(handler, dbPath, query)),
      this.loadContactNameIndex(location),
    ]);

    result.messages = this.applyContactNamesToMessages(result.messages, contactIndex);

    const attachmentResolver =
      location.kind === 'ios-backup'
        ? new IosAttachmentPhotoResolver(location, this.index)
        : location.kind === 'android-backup'
          ? new AndroidAttachmentPhotoResolver(location, this.index)
          : null;
    try {
      for (const msg of result.messages) {
        if (!msg.attachments) continue;
        for (const att of msg.attachments) {
          att.photoId =
            this.findPhotoForAttachment(location.id, msg.chatId, msg.id, att.attachmentId) ??
            attachmentResolver?.resolve(msg, att);
        }
      }
    } finally {
      attachmentResolver?.close();
    }
    return result;
  }

  private loadMessagesForQuery(
    handler: ReturnType<typeof getHandler>,
    dbPath: string,
    query: PhoneMessagesQuery,
  ): PhoneMessagesResult {
    const result = handler.readMessages(dbPath, query);
    if (
      query.highlightMessageId == null ||
      query.beforeId != null ||
      result.messages.some((m) => m.id === query.highlightMessageId)
    ) {
      return result;
    }

    const limit = Math.min(query.limit ?? 50, 200);
    const anchored = handler.readMessages(dbPath, {
      chatId: query.chatId,
      beforeId: query.highlightMessageId + 1,
      limit,
    });
    if (anchored.messages.some((m) => m.id === query.highlightMessageId)) {
      return anchored;
    }
    return result;
  }

  async listContacts(location: ManagedLocation, search?: string): Promise<PhoneContact[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'contacts');
    if (!dbPath) return [];
    return handler.readContacts(dbPath, search);
  }

  async listContactMedia(
    location: ManagedLocation,
    contactId: string,
  ): Promise<PhoneContactMediaResult> {
    assertBackupReady(location);
    const contacts = await this.listContacts(location);
    const contact = contacts.find((entry) => entry.id === contactId);
    if (!contact) return { photoIds: [] };

    return { photoIds: collectContactMediaPhotoIds(this.index, location.id, contact) };
  }

  async resolveContactAvatar(
    location: ManagedLocation,
    contactId: string,
  ): Promise<{ path: string; contentType: string } | null> {
    assertBackupReady(location);
    const cached = findCachedContactAvatar(location.id, contactId);
    if (cached) return cached;

    if (location.kind !== 'ios-backup') return null;

    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'contacts');
    if (!dbPath) return null;

    const blob = readIosContactAvatar(dbPath, contactId);
    if (!blob) return null;

    return writeContactAvatarCache(location.id, contactId, blob);
  }

  async listCalendarEvents(
    location: ManagedLocation,
    query: PhoneCalendarQuery,
  ): Promise<PhoneCalendarEvent[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'calendar');
    if (!dbPath) return [];
    return handler.readCalendar(dbPath, query);
  }

  async listNotes(location: ManagedLocation, search?: string): Promise<PhoneNote[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'notes');
    if (!dbPath) return [];
    return handler.readNotes(dbPath, search);
  }

  async listMail(location: ManagedLocation, search?: string): Promise<PhoneEmail[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'mail');
    if (!dbPath) return [];
    return handler.readMail(dbPath, search);
  }

  async listBrowserHistory(
    location: ManagedLocation,
    search?: string,
  ): Promise<PhoneBrowserHistoryEntry[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const refs = await handler.discoverBrowserHistoryDbs(location);
    if (refs.length === 0) return [];

    const batches: PhoneBrowserHistoryEntry[][] = [];
    for (const ref of refs) {
      const entries = handler.readBrowserHistory(ref.dbPath, ref.relativePath, search);
      if (entries.length > 0) batches.push(entries);
    }

    return mergeBrowserHistoryEntries(batches.flat(), search);
  }

  async listCalls(location: ManagedLocation, search?: string): Promise<PhoneCallEntry[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'call-history');
    if (!dbPath) return [];
    const calls = handler.readCallHistory(dbPath, search);
    const contactIndex = await this.loadContactNameIndex(location);
    if (contactIndex.size === 0) return calls;
    return calls.map((call) => {
      if (call.contactName || !call.number) return call;
      const name = resolveHandleToName(call.number, contactIndex);
      return name ? { ...call, contactName: name } : call;
    });
  }

  async listVoicemail(location: ManagedLocation, search?: string): Promise<PhoneVoicemailEntry[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'voicemail');
    if (!dbPath) return [];

    if (location.kind === 'ios-backup') {
      const session = getBackupSession(location.id) as IosKeybagSession | undefined;
      const checkAudio = createIosVoicemailAudioChecker(location);
      const entries = readIosVoicemail(dbPath, search, {
        checkAudio,
        backupRoot: session?.backupRoot,
      });
      const contactIndex = await this.loadContactNameIndex(location);
      if (contactIndex.size === 0) return entries;
      return entries.map((entry) => {
        if (entry.contactName || !entry.sender) return entry;
        const name = resolveHandleToName(entry.sender, contactIndex);
        return name ? { ...entry, contactName: name } : entry;
      });
    }

    return handler.readVoicemail(dbPath, search);
  }

  async resolveVoicemailAudioPath(
    location: ManagedLocation,
    entryId: string,
  ): Promise<{ path: string; contentType: string } | null> {
    assertBackupReady(location);
    const entries = await this.listVoicemail(location);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry?.audioAvailable) return null;
    const handler = getHandler(location);
    if (!handler.resolveVoicemailAudio) return null;
    const audioPath = await handler.resolveVoicemailAudio(location, entry);
    if (!audioPath) return null;
    return { path: audioPath, contentType: guessMediaContentType(audioPath) };
  }

  getPhotoMessageLink(photoId: string): PhoneMessageLink | null {
    const photo = this.index.get(photoId);
    if (!photo?.backupRef || photo.backupRef.source !== 'messages') return null;
    const ctx = photo.backupRef.messageContext;
    if (!ctx?.messageId || !ctx.chatId) {
      return {
        locationId: photo.locationId,
        chatId: ctx?.chatId ?? 0,
        messageId: ctx?.messageId ?? 0,
        handle: ctx?.handle,
        dateMs: ctx?.dateMs,
        isFromMe: ctx?.isFromMe,
        needsRescan: true,
      };
    }
    return {
      locationId: photo.locationId,
      chatId: ctx.chatId,
      messageId: ctx.messageId,
      handle: ctx.handle,
      dateMs: ctx.dateMs,
      isFromMe: ctx.isFromMe,
    };
  }

  private findPhotoForAttachment(
    locationId: string,
    chatId: number,
    messageId: number,
    attachmentId?: number,
  ): string | undefined {
    let found: string | undefined;
    this.index.forEachByLocation(locationId, (photo) => {
      if (found) return;
      const ctx = photo.backupRef?.messageContext;
      if (!ctx) return;
      if (ctx.chatId === chatId && ctx.messageId === messageId) {
        if (attachmentId === undefined || ctx.attachmentId === attachmentId) {
          found = photo.id;
        }
      }
    });
    return found;
  }
}
