import type { ManagedLocation } from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { isBackupLocation } from '../detect';
import { getBackupSession } from '../session';
import { getHandlerForLocation } from '../handlers/registry';
import {
  buildContactNameIndex,
  contactHandleKeys,
  handleMatchesContactKeys,
  resolveHandleToName,
  resolvePartyLabel,
  type ContactNameIndex,
} from '../phone/contactLookup';
import type {
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneCallEntry,
  PhoneContact,
  PhoneContactMediaResult,
  PhoneEmail,
  PhoneMessage,
  PhoneMessageAttachment,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
  PhoneBrowserHistoryEntry,
  PhoneVoicemailEntry,
} from '../../../../src/shared/types';
import { IosAttachmentPhotoResolver } from './attachmentPhotos';
import { normalizeAttachmentPath } from '../ios/smsDb';
import { AndroidAttachmentPhotoResolver } from './androidAttachmentPhotos';
import { getOrCreatePhoneBackupRepository } from '../repositories/factory';
import type { PhoneBackupRepository } from '../repositories/interfaces/phoneBackupRepository';
import { guessMediaContentType } from '../../mediaServe';
import { AppDataService } from './appDataService';

function assertBackupReady(location: ManagedLocation): void {
  if (!isBackupLocation(location.kind)) throw new Error('Not a phone backup location.');
  if (location.backupMeta?.locked) throw new Error('Backup is locked. Unlock it first.');
  if (!getBackupSession(location.id)) throw new Error('Backup session not initialized.');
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
  private readonly appData = new AppDataService();

  constructor(private index: PhotoIndex) {}

  private getRepo(location: ManagedLocation): PhoneBackupRepository {
    return getOrCreatePhoneBackupRepository(location, this.index);
  }

  private async ensureSessionIfNeeded(location: ManagedLocation): Promise<void> {
    if (getBackupSession(location.id)) return;
    const handler = getHandlerForLocation(location);
    if (handler) {
      try {
        await handler.ensureSession(location);
      } catch {
        // keep original assert error below
      }
    }
  }

  async getCapabilities(location: ManagedLocation): Promise<PhoneBrowserCapabilities> {
    await this.ensureSessionIfNeeded(location);
    assertBackupReady(location);
    const repo = this.getRepo(location);
    const capabilities = await repo.getCapabilities({ location, index: this.index });

    try {
      const apps = await this.appData.listApps(location);
      if (this.appData.hasAppsCategory(apps)) {
        if (!capabilities.categories.includes('apps')) {
          capabilities.categories = [...capabilities.categories, 'apps'];
        }
        capabilities.apps = apps;
      }
    } catch {
      // app inventory is optional
    }

    return capabilities;
  }

  getAppDataService(): AppDataService {
    return this.appData;
  }

  private async loadContactNameIndex(
    location: ManagedLocation,
    repo: PhoneBackupRepository,
  ): Promise<ContactNameIndex> {
    const cache =
      'getContactNameIndexCache' in repo && typeof repo.getContactNameIndexCache === 'function'
        ? (repo as { getContactNameIndexCache(): { getContactNameIndex(): ContactNameIndex | null; setContactNameIndex(v: ContactNameIndex): void } }).getContactNameIndexCache()
        : null;

    if (cache) {
      const existing = cache.getContactNameIndex();
      if (existing) return existing;
    }

    const contacts = await repo.listContacts();
    const index = buildContactNameIndex(contacts);
    cache?.setContactNameIndex(index);
    return index;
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
    const repo = this.getRepo(location);
    const dbPath = await repo.resolveDbPath('sms');
    if (!dbPath) return [];

    const [contactIndex, messageMatches, allChats] = await Promise.all([
      this.loadContactNameIndex(location, repo),
      repo.listChats(search),
      search?.trim() ? repo.listChats() : Promise.resolve([]),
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
    const repo = this.getRepo(location);
    const dbPath = await repo.resolveDbPath('sms');
    if (!dbPath) return { messages: [], hasMore: false };

    const [result, contactIndex] = await Promise.all([
      repo.getMessages(query),
      this.loadContactNameIndex(location, repo),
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
            this.findPhotoForAttachmentPath(location.id, att) ??
            attachmentResolver?.resolve(msg, att);
        }
      }
    } finally {
      attachmentResolver?.close();
    }
    return result;
  }

  async listContacts(location: ManagedLocation, search?: string): Promise<PhoneContact[]> {
    assertBackupReady(location);
    return this.getRepo(location).listContacts(search);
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
    const repo = this.getRepo(location);
    if (repo.resolveContactAvatar) {
      return repo.resolveContactAvatar(contactId);
    }
    return null;
  }

  async listCalendarEvents(
    location: ManagedLocation,
    query: PhoneCalendarQuery,
  ): Promise<PhoneCalendarEvent[]> {
    assertBackupReady(location);
    return this.getRepo(location).listCalendarEvents(query);
  }

  async listNotes(location: ManagedLocation, search?: string): Promise<PhoneNote[]> {
    assertBackupReady(location);
    return this.getRepo(location).listNotes(search);
  }

  async listMail(location: ManagedLocation, search?: string): Promise<PhoneEmail[]> {
    assertBackupReady(location);
    return this.getRepo(location).listMail(search);
  }

  async listBrowserHistory(
    location: ManagedLocation,
    search?: string,
  ): Promise<PhoneBrowserHistoryEntry[]> {
    assertBackupReady(location);
    return this.getRepo(location).listBrowserHistory(search);
  }

  async listCalls(location: ManagedLocation, search?: string): Promise<PhoneCallEntry[]> {
    assertBackupReady(location);
    const repo = this.getRepo(location);
    const calls = await repo.listCalls(search);
    const contactIndex = await this.loadContactNameIndex(location, repo);
    if (contactIndex.size === 0) return calls;
    return calls.map((call) => {
      if (call.contactName || !call.number) return call;
      const name = resolveHandleToName(call.number, contactIndex);
      return name ? { ...call, contactName: name } : call;
    });
  }

  async listVoicemail(location: ManagedLocation, search?: string): Promise<PhoneVoicemailEntry[]> {
    assertBackupReady(location);
    const repo = this.getRepo(location);
    const entries = await repo.listVoicemail(search);
    const contactIndex = await this.loadContactNameIndex(location, repo);
    if (contactIndex.size === 0) return entries;
    return entries.map((entry) => {
      if (entry.contactName || !entry.sender) return entry;
      const name = resolveHandleToName(entry.sender, contactIndex);
      return name ? { ...entry, contactName: name } : entry;
    });
  }

  async resolveVoicemailAudioPath(
    location: ManagedLocation,
    entryId: string,
  ): Promise<{ path: string; contentType: string } | null> {
    assertBackupReady(location);
    const repo = this.getRepo(location);
    const entries = await this.listVoicemail(location);
    const entry = entries.find((e) => e.id === entryId);
    if (!entry?.audioAvailable) return null;
    if (!repo.resolveVoicemailAudio) return null;
    const audioPath = await repo.resolveVoicemailAudio(entry);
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

  private findPhotoForAttachmentPath(
    locationId: string,
    att: PhoneMessageAttachment,
  ): string | undefined {
    const storagePath = att.storagePath ?? att.fileName;
    if (!storagePath) return undefined;

    const normalized = normalizeAttachmentPath(storagePath).toLowerCase();
    const basename = normalized.split('/').pop();

    let found: string | undefined;
    this.index.forEachByLocation(locationId, (photo) => {
      if (found) return;
      const refPath = photo.backupRef?.relativePath?.replace(/\\/g, '/').toLowerCase();
      if (!refPath) return;
      if (refPath === normalized) {
        found = photo.id;
        return;
      }
      if (
        basename &&
        refPath.includes('library/sms/attachments/') &&
        refPath.endsWith(`/${basename}`)
      ) {
        found = photo.id;
      }
    });
    return found;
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
