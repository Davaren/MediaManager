import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PhoneBackupExportResult,
  PhoneCategory,
  PhoneChatSummary,
  PhoneMessage,
  PhotoRecord,
} from '../../../../src/shared/types';
import { copyBackupPhotoToDest } from '../../downloadPhotos';
import type { PhoneBrowserService } from '../phone/service';
import {
  formatCalendarMd,
  formatContactsMd,
  formatConversationMd,
  formatExportReadme,
  formatBrowserHistoryMd,
  formatMailMd,
  formatNoteMd,
  type AttachmentRef,
} from './markdown';
import { sanitizePathSegment, uniqueDirPath, uniqueFilePath } from './sanitize';

const MESSAGE_PAGE_SIZE = 200;

async function fetchAllMessages(
  phoneBrowser: PhoneBrowserService,
  location: ManagedLocation,
  chatId: number,
): Promise<PhoneMessage[]> {
  const all: PhoneMessage[] = [];
  let beforeId: number | undefined;

  for (;;) {
    const result = await phoneBrowser.getMessages(location, {
      chatId,
      beforeId,
      limit: MESSAGE_PAGE_SIZE,
    });
    if (result.messages.length === 0) break;
    all.unshift(...result.messages);
    if (!result.hasMore) break;
    beforeId = result.messages[0]?.id;
    if (beforeId === undefined) break;
  }

  return all;
}

function collectPhotosForLocation(
  photos: PhotoRecord[],
  source: 'camera' | 'music',
): PhotoRecord[] {
  return photos.filter((p) => p.backupRef?.source === source);
}

async function copyMediaBatch(
  photos: PhotoRecord[],
  destDir: string,
  getLocation: (locationId: string) => ManagedLocation | undefined,
): Promise<{ saved: number; failed: number }> {
  let saved = 0;
  let failed = 0;
  fs.mkdirSync(destDir, { recursive: true });

  for (const photo of photos) {
    try {
      const location = getLocation(photo.locationId);
      const outPath = uniqueFilePath(destDir, photo.name);
      await copyBackupPhotoToDest(photo, location, outPath);
      saved++;
    } catch {
      failed++;
    }
  }

  return { saved, failed };
}

async function exportChat(
  phoneBrowser: PhoneBrowserService,
  location: ManagedLocation,
  chat: PhoneChatSummary,
  messagesDir: string,
  getLocation: (locationId: string) => ManagedLocation | undefined,
  getPhoto: (photoId: string) => PhotoRecord | undefined,
): Promise<void> {
  const chatDir = uniqueDirPath(messagesDir, chat.title);
  fs.mkdirSync(chatDir, { recursive: true });

  const messages = await fetchAllMessages(phoneBrowser, location, chat.id);
  const attachmentsDir = path.join(chatDir, 'attachments');
  const attachmentRefs = new Map<string, AttachmentRef[]>();

  for (const msg of messages) {
    if (!msg.attachments?.length) continue;
    const refs: AttachmentRef[] = [];

    for (const att of msg.attachments) {
      if (att.photoId) {
        const photo = getPhoto(att.photoId);
        if (photo) {
          fs.mkdirSync(attachmentsDir, { recursive: true });
          const fileName = att.fileName ?? photo.name;
          const destPath = uniqueFilePath(attachmentsDir, fileName);
          try {
            await copyBackupPhotoToDest(photo, getLocation(location.id), destPath);
            const relativePath = path.posix.join(
              'attachments',
              path.basename(destPath),
            );
            refs.push({
              attachmentId: att.attachmentId,
              fileName: att.fileName,
              mimeType: att.mimeType,
              relativePath,
            });
          } catch {
            refs.push({
              attachmentId: att.attachmentId,
              fileName: att.fileName,
              mimeType: att.mimeType,
              notIndexed: true,
            });
          }
        } else {
          refs.push({
            attachmentId: att.attachmentId,
            fileName: att.fileName,
            mimeType: att.mimeType,
            notIndexed: true,
          });
        }
      } else {
        refs.push({
          attachmentId: att.attachmentId,
          fileName: att.fileName,
          mimeType: att.mimeType,
          notIndexed: true,
        });
      }
    }

    if (refs.length > 0) attachmentRefs.set(String(msg.id), refs);
  }

  const md = formatConversationMd(chat, messages, attachmentRefs);
  fs.writeFileSync(path.join(chatDir, 'conversation.md'), md, 'utf8');
}

export async function exportPhoneBackupToFolder(
  location: ManagedLocation,
  phoneBrowser: PhoneBrowserService,
  getLocation: (locationId: string) => ManagedLocation | undefined,
  getPhotosForLocation: (locationId: string) => PhotoRecord[],
  getPhoto: (photoId: string) => PhotoRecord | undefined,
  destDir: string,
): Promise<PhoneBackupExportResult> {
  const deviceName = location.backupMeta?.deviceName ?? location.label ?? 'Phone backup';
  const rootDir = uniqueDirPath(destDir, `${sanitizePathSegment(deviceName)} Export`);
  fs.mkdirSync(rootDir, { recursive: true });

  const exported: { category: string; count: number }[] = [];
  const errors: { category: string; detail: string }[] = [];
  let mediaSaved = 0;
  let mediaFailed = 0;

  const caps = await phoneBrowser.getCapabilities(location);
  const categories = new Set<PhoneCategory>(caps.categories);
  const allPhotos = getPhotosForLocation(location.id);

  if (categories.has('messages')) {
    try {
      const chats = await phoneBrowser.listChats(location);
      const messagesDir = path.join(rootDir, 'messages');
      fs.mkdirSync(messagesDir, { recursive: true });
      for (const chat of chats) {
        try {
          await exportChat(
            phoneBrowser,
            location,
            chat,
            messagesDir,
            getLocation,
            getPhoto,
          );
        } catch (err) {
          errors.push({
            category: 'messages',
            detail: `Chat "${chat.title}": ${err instanceof Error ? err.message : String(err)}`,
          });
        }
      }
      exported.push({ category: 'messages', count: chats.length });
    } catch (err) {
      errors.push({
        category: 'messages',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('contacts')) {
    try {
      const contacts = await phoneBrowser.listContacts(location);
      const contactsDir = path.join(rootDir, 'contacts');
      fs.mkdirSync(contactsDir, { recursive: true });
      fs.writeFileSync(
        path.join(contactsDir, 'contacts.md'),
        formatContactsMd(contacts),
        'utf8',
      );
      exported.push({ category: 'contacts', count: contacts.length });
    } catch (err) {
      errors.push({
        category: 'contacts',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('calendar')) {
    try {
      const events = await phoneBrowser.listCalendarEvents(location, {});
      const calendarDir = path.join(rootDir, 'calendar');
      fs.mkdirSync(calendarDir, { recursive: true });
      fs.writeFileSync(
        path.join(calendarDir, 'calendar.md'),
        formatCalendarMd(events),
        'utf8',
      );
      exported.push({ category: 'calendar', count: events.length });
    } catch (err) {
      errors.push({
        category: 'calendar',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('notes')) {
    try {
      const notes = await phoneBrowser.listNotes(location);
      const notesDir = path.join(rootDir, 'notes');
      fs.mkdirSync(notesDir, { recursive: true });
      for (const note of notes) {
        const filePath = uniqueFilePath(
          notesDir,
          `${sanitizePathSegment(note.title || 'Untitled')}.md`,
        );
        fs.writeFileSync(filePath, formatNoteMd(note), 'utf8');
      }
      exported.push({ category: 'notes', count: notes.length });
    } catch (err) {
      errors.push({
        category: 'notes',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('mail')) {
    try {
      const emails = await phoneBrowser.listMail(location);
      const mailDir = path.join(rootDir, 'mail');
      fs.mkdirSync(mailDir, { recursive: true });
      fs.writeFileSync(path.join(mailDir, 'mail.md'), formatMailMd(emails), 'utf8');
      exported.push({ category: 'mail', count: emails.length });
    } catch (err) {
      errors.push({
        category: 'mail',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('browser-history')) {
    try {
      const history = await phoneBrowser.listBrowserHistory(location);
      const historyDir = path.join(rootDir, 'browser-history');
      fs.mkdirSync(historyDir, { recursive: true });
      fs.writeFileSync(
        path.join(historyDir, 'browser-history.md'),
        formatBrowserHistoryMd(history),
        'utf8',
      );
      exported.push({ category: 'browser-history', count: history.length });
    } catch (err) {
      errors.push({
        category: 'browser-history',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('camera-roll')) {
    try {
      const cameraPhotos = collectPhotosForLocation(allPhotos, 'camera');
      const cameraDir = path.join(rootDir, 'media', 'camera-roll');
      const result = await copyMediaBatch(cameraPhotos, cameraDir, getLocation);
      mediaSaved += result.saved;
      mediaFailed += result.failed;
      exported.push({ category: 'camera-roll', count: cameraPhotos.length });
    } catch (err) {
      errors.push({
        category: 'camera-roll',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  if (categories.has('music')) {
    try {
      const musicPhotos = collectPhotosForLocation(allPhotos, 'music');
      const musicDir = path.join(rootDir, 'media', 'music');
      const result = await copyMediaBatch(musicPhotos, musicDir, getLocation);
      mediaSaved += result.saved;
      mediaFailed += result.failed;
      exported.push({ category: 'music', count: musicPhotos.length });
    } catch (err) {
      errors.push({
        category: 'music',
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  const readme = formatExportReadme(location, new Date(), exported);
  fs.writeFileSync(path.join(rootDir, 'README.md'), readme, 'utf8');

  return {
    rootDir,
    exported,
    media: { saved: mediaSaved, failed: mediaFailed },
    errors,
  };
}
