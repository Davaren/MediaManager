import type { ManagedLocation } from '../../../../src/shared/types';
import { isBackupLocation } from '../detect';
import { getBackupSession } from '../session';
import { getHandlerForLocation, getHandlerForSession } from '../handlers/registry';
import type { PhoneDbKey } from '../handlers/types';
import {
  buildContactNameIndex,
  resolveHandleToName,
  resolvePartyLabel,
  type ContactNameIndex,
} from '../phone/contactLookup';
import type {
  PhoneBrowserCapabilities,
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCategoryIssue,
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
import { PhoneDbUnavailableError, phoneDbKeyToCategory } from './phoneDbErrors';
import { iosManifestHasPhoneDb } from '../handlers/ios/resolvePhoneDb';
import {
  discoverBrowserHistoryDbs,
  iosManifestHasBrowserHistory,
  androidHasBrowserHistory,
} from './browserHistory/discovery';
import { mergeBrowserHistoryEntries } from './browserHistory/readers';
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

export class PhoneBrowserService {
  constructor(private index: PhotoIndex) {}

  async getCapabilities(location: ManagedLocation): Promise<PhoneBrowserCapabilities> {
    assertBackupReady(location);
    const handler = getHandler(location);
    const keys: PhoneDbKey[] = ['sms', 'contacts', 'calendar', 'notes', 'mail', 'browser-history'];
    const paths: Partial<Record<PhoneDbKey, string | null>> = {};
    const unavailable: PhoneCategoryIssue[] = [];
    const manifestKeys: Partial<Record<PhoneDbKey, boolean>> = {};

    if (location.kind === 'ios-backup') {
      const session = getBackupSession(location.id) as IosKeybagSession | undefined;
      if (session) {
        for (const key of keys) {
          if (key === 'browser-history') {
            manifestKeys[key] = iosManifestHasBrowserHistory(session);
          } else {
            manifestKeys[key] = iosManifestHasPhoneDb(session, key);
          }
        }
      }
    }

    const browserHistoryDbs = await handler.discoverBrowserHistoryDbs(location);
    if (browserHistoryDbs.length > 0) {
      paths['browser-history'] = browserHistoryDbs[0].dbPath;
    } else if (location.kind === 'android-backup') {
      const session = getBackupSession(location.id);
      if (session && session.type === 'android' && androidHasBrowserHistory(session.extractDir)) {
        manifestKeys['browser-history'] = true;
      }
    }

    await Promise.all(
      keys.filter((key) => key !== 'browser-history').map(async (key) => {
        try {
          paths[key] = await handler.resolvePhoneDb(location, key);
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

    const categories =
      location.kind === 'ios-backup'
        ? handler.availablePhoneCategories(paths, manifestKeys)
        : handler.availablePhoneCategories(paths);

    return {
      categories,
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
