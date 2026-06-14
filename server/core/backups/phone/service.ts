import type { ManagedLocation } from '../../../../src/shared/types';
import { isBackupLocation } from '../detect';
import { getBackupSession } from '../session';
import { getHandlerForLocation, getHandlerForSession } from '../handlers/registry';
import type { PhoneDbKey } from './types';
import {
  buildContactNameIndex,
  resolveHandleToName,
  resolvePartyLabel,
  type ContactNameIndex,
} from '../phone/contactLookup';
import type {
  PhoneBrowserCapabilities,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneMessageLink,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
} from '../../../../src/shared/types';
import type { PhotoIndex } from '../../store';
import { IosAttachmentPhotoResolver } from './attachmentPhotos';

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

export class PhoneBrowserService {
  constructor(private index: PhotoIndex) {}

  async getCapabilities(location: ManagedLocation): Promise<PhoneBrowserCapabilities> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const keys: PhoneDbKey[] = ['sms', 'contacts', 'calendar', 'notes', 'mail'];
    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    await Promise.all(
      keys.map(async (key) => {
        paths[key] = await handler.resolvePhoneDb(location, key);
      }),
    );
    return { categories: handler.availablePhoneCategories(paths) };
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
      Promise.resolve(handler.readMessages(dbPath, query)),
      this.loadContactNameIndex(location),
    ]);

    result.messages = this.applyContactNamesToMessages(result.messages, contactIndex);

    const attachmentResolver =
      location.kind === 'ios-backup' ? new IosAttachmentPhotoResolver(location, this.index) : null;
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

  async listContacts(location: ManagedLocation, search?: string): Promise<PhoneContact[]> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const dbPath = await handler.resolvePhoneDb(location, 'contacts');
    if (!dbPath) return [];
    return handler.readContacts(dbPath, search);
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
