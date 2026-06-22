import * as fs from 'fs';
import * as path from 'path';
import type {
  PhoneBrowserHistoryEntry,
  PhoneCalendarEvent,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneNote,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { PhoneBrowserService } from '../phone/service';
import { copyBackupPhotoToDest } from '../../downloadPhotos';
import { copyAppleBundleToDir } from '../../appleMediaBundle';
import { resolvePhotoDiskPath } from '../../backups/resolve';
import type { PhotoIndex } from '../../store';
import {
  browserHistoryDedupKey,
  calendarEventDedupKey,
  chatDedupKey,
  contactDedupKey,
  mailDedupKey,
  messageDedupKey,
  noteDedupKey,
} from './dedupKeys';
import {
  copyBackupPhotoDeduped,
  resolvePhotoSha256,
  type MediaDedupContext,
} from './mediaDedup';
import {
  formatBrowserHistoryMd,
  formatCalendarMd,
  formatContactsMd,
  formatConversationMd,
  formatMailMd,
  formatNoteMd,
  type AttachmentRef,
} from './markdown';
import { sanitizePathSegment, uniqueDirPath, uniqueFilePath } from './sanitize';
import { copyMessageAttachments } from './attachments';
import type { PhoneBrowseConversation, PhoneBrowseMediaItem } from './html';
import type { PhoneBackupExportContext } from './types';
import { exportAppReaderChats, exportAppSandboxes } from './appsExport';

const MESSAGE_PAGE_SIZE = 200;

export async function fetchAllMessages(
  phoneBrowser: PhoneBrowserService,
  location: import('../../../../src/shared/types').ManagedLocation,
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

export function collectPhotosForLocation(
  photos: PhotoRecord[],
  source: 'camera' | 'music',
  preserveAppleOriginals = true,
): PhotoRecord[] {
  const filtered = photos.filter((p) => p.backupRef?.source === source);
  if (!preserveAppleOriginals) return filtered;
  return filtered.filter((p) => p.livePhotoRole !== 'companion');
}

export interface ExportedChatData {
  chat: PhoneChatSummary;
  chatDirName: string;
  messages: PhoneMessage[];
  attachmentRefs: Map<string, AttachmentRef[]>;
}

function reportProgress(
  ctx: PhoneBackupExportContext,
  phase: import('../../../../src/shared/types').PhoneBackupExportProgress['phase'],
  done: number,
  total: number,
  label: string,
): void {
  ctx.onProgress?.({ phase, done, total, label });
}

function throwIfCancelled(ctx: PhoneBackupExportContext): void {
  if (ctx.isCancelled?.()) throw new Error('Phone backup export cancelled.');
}

async function resolveAttachmentSha256s(
  msg: PhoneMessage,
  location: import('../../../../src/shared/types').ManagedLocation,
  ctx: PhoneBackupExportContext,
): Promise<string[]> {
  const hashes: string[] = [];
  for (const att of msg.attachments ?? []) {
    if (!att.photoId) continue;
    const photo = ctx.getPhoto(att.photoId);
    if (!photo) continue;
    const sha256 = await resolvePhotoSha256(photo, location, ctx.hashStore);
    if (sha256) hashes.push(sha256);
  }
  return hashes;
}

interface MergedChat {
  title: string;
  chatKey: string;
  lastMessageAt?: number;
  messages: PhoneMessage[];
  messageKeys: Set<string>;
  pendingAttachments: Map<string, { photoId: string; fileName?: string; mimeType?: string; attachmentId?: number }[]>;
}

async function exportSingleMessages(ctx: PhoneBackupExportContext): Promise<void> {
  const location = ctx.sources[0]!;
  const caps = await ctx.phoneBrowser.getCapabilities(location);
  if (!caps.categories.includes('messages')) return;

  try {
    const chats = await ctx.phoneBrowser.listChats(location);
    ctx.browseData.chats = chats;
    const messagesDir = path.join(ctx.rootDir, 'messages');
    fs.mkdirSync(messagesDir, { recursive: true });

    for (const chat of chats) {
      try {
        const chatDir = uniqueDirPath(messagesDir, chat.title);
        fs.mkdirSync(chatDir, { recursive: true });
        const chatDirName = path.basename(chatDir);
        const messages = await fetchAllMessages(ctx.phoneBrowser, location, chat.id);
        const attachmentsDir = path.join(chatDir, 'attachments');
        const attachmentRefs = new Map<string, AttachmentRef[]>();

        for (const msg of messages) {
          if (!msg.attachments?.length) continue;
          const refs = await copyMessageAttachments(
            msg,
            attachmentsDir,
            ctx.getPhoto,
            ctx.getLocation,
            location.id,
            ctx.dedup,
          );
          if (refs.length > 0) attachmentRefs.set(String(msg.id), refs);
        }

        const md = formatConversationMd(chat, messages, attachmentRefs);
        fs.writeFileSync(path.join(chatDir, 'conversation.md'), md, 'utf8');
        ctx.browseData.conversations.push({
          chat,
          chatDirName,
          messages,
          attachmentRefs,
        });
      } catch (err) {
        ctx.errors.push({
          category: 'messages',
          detail: `Chat "${chat.title}": ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
    ctx.exported.push({ category: 'messages', count: chats.length });
  } catch (err) {
    ctx.errors.push({
      category: 'messages',
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

async function exportMergedMessages(ctx: PhoneBackupExportContext): Promise<void> {
  if (!ctx.dedup) return;

  const errors: { category: string; detail: string }[] = [];
  const chatsByKey = new Map<string, MergedChat>();
  let processedChats = 0;
  let totalChats = 0;

  for (const location of ctx.sources) {
    throwIfCancelled(ctx);
    const caps = await ctx.phoneBrowser.getCapabilities(location);
    if (!caps.categories.includes('messages')) continue;
    try {
      totalChats += (await ctx.phoneBrowser.listChats(location)).length;
    } catch {
      /* counted during merge */
    }
  }

  for (const location of ctx.sources) {
    throwIfCancelled(ctx);
    const caps = await ctx.phoneBrowser.getCapabilities(location);
    if (!caps.categories.includes('messages')) continue;

    let chats: PhoneChatSummary[] = [];
    try {
      chats = await ctx.phoneBrowser.listChats(location);
    } catch (err) {
      errors.push({
        category: 'messages',
        detail: `${location.label ?? location.path}: ${err instanceof Error ? err.message : String(err)}`,
      });
      continue;
    }

    for (const chat of chats) {
      throwIfCancelled(ctx);
      processedChats++;
      reportProgress(ctx, 'merging-messages', processedChats, Math.max(totalChats, 1), 'Merging messages');

      try {
        const messages = await fetchAllMessages(ctx.phoneBrowser, location, chat.id);
        const chatKey = chatDedupKey(chat, messages);
        let merged = chatsByKey.get(chatKey);
        if (!merged) {
          merged = {
            title: chat.title,
            chatKey,
            lastMessageAt: chat.lastMessageAt,
            messages: [],
            messageKeys: new Set(),
            pendingAttachments: new Map(),
          };
          chatsByKey.set(chatKey, merged);
        } else if (chat.lastMessageAt && (!merged.lastMessageAt || chat.lastMessageAt > merged.lastMessageAt)) {
          merged.lastMessageAt = chat.lastMessageAt;
        }

        for (const msg of messages) {
          const attHashes = await resolveAttachmentSha256s(msg, location, ctx);
          const msgKey = messageDedupKey(chatKey, msg, attHashes);
          if (merged.messageKeys.has(msgKey)) continue;
          merged.messageKeys.add(msgKey);
          merged.messages.push(msg);

          if (msg.attachments?.length) {
            merged.pendingAttachments.set(
              String(msg.id),
              msg.attachments
                .filter((att) => att.photoId)
                .map((att) => ({
                  photoId: att.photoId!,
                  fileName: att.fileName,
                  mimeType: att.mimeType,
                  attachmentId: att.attachmentId,
                })),
            );
          }
        }
      } catch (err) {
        errors.push({
          category: 'messages',
          detail: `Chat "${chat.title}" (${location.label ?? location.path}): ${err instanceof Error ? err.message : String(err)}`,
        });
      }
    }
  }

  const messagesDir = path.join(ctx.rootDir, 'messages');
  fs.mkdirSync(messagesDir, { recursive: true });
  const conversations: PhoneBrowseConversation[] = [];

  for (const merged of chatsByKey.values()) {
    merged.messages.sort((a, b) => a.dateMs - b.dateMs);
    const chatDir = uniqueDirPath(messagesDir, merged.title);
    fs.mkdirSync(chatDir, { recursive: true });
    const attachmentsDir = path.join(chatDir, 'attachments');
    const attachmentRefs = new Map<string, AttachmentRef[]>();

    for (const msg of merged.messages) {
      const pending = merged.pendingAttachments.get(String(msg.id));
      if (!pending?.length) continue;
      const refs: AttachmentRef[] = [];

      for (const att of pending) {
        const photo = ctx.getPhoto(att.photoId);
        if (photo) {
          fs.mkdirSync(attachmentsDir, { recursive: true });
          const copied = await copyBackupPhotoDeduped(
            photo,
            attachmentsDir,
            ctx.dedup,
            att.fileName ?? photo.name,
          );
          if (copied) {
            refs.push({
              attachmentId: att.attachmentId,
              fileName: att.fileName,
              mimeType: att.mimeType,
              relativePath: path.posix.join(
                'attachments',
                path.basename(copied.absolutePath),
              ),
            });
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

    const chatSummary: PhoneChatSummary = {
      id: 0,
      title: merged.title,
      lastMessageAt: merged.lastMessageAt,
    };
    const md = formatConversationMd(chatSummary, merged.messages, attachmentRefs);
    fs.writeFileSync(path.join(chatDir, 'conversation.md'), md, 'utf8');
    conversations.push({
      chat: chatSummary,
      chatDirName: path.basename(chatDir),
      messages: merged.messages,
      attachmentRefs,
    });
  }

  if (chatsByKey.size > 0) {
    ctx.exported.push({ category: 'messages', count: chatsByKey.size });
    ctx.browseData.chats = conversations.map((c) => c.chat);
    ctx.browseData.conversations = conversations;
  }
  ctx.errors.push(...errors);
}

async function collectDeduped<T>(
  ctx: PhoneBackupExportContext,
  category: PhoneCategory,
  label: string,
  fetch: (location: import('../../../../src/shared/types').ManagedLocation) => Promise<T[]>,
  keyFn: (item: T) => string,
): Promise<T[]> {
  const seen = new Set<string>();
  const items: T[] = [];

  for (let i = 0; i < ctx.sources.length; i++) {
    throwIfCancelled(ctx);
    const location = ctx.sources[i]!;
    if (ctx.mode === 'merge') {
      reportProgress(ctx, 'merging-data', i + 1, ctx.sources.length, label);
    }

    const caps = await ctx.phoneBrowser.getCapabilities(location);
    if (!caps.categories.includes(category)) continue;

    try {
      const list = await fetch(location);
      for (const item of list) {
        const key = keyFn(item);
        if (seen.has(key)) continue;
        seen.add(key);
        items.push(item);
      }
    } catch (err) {
      ctx.errors.push({
        category,
        detail: `${location.label ?? location.path}: ${err instanceof Error ? err.message : String(err)}`,
      });
    }
  }

  return items;
}

function writeContacts(ctx: PhoneBackupExportContext, contacts: PhoneContact[]): void {
  if (contacts.length === 0) return;
  ctx.browseData.contacts = contacts;
  const contactsDir = path.join(ctx.rootDir, 'contacts');
  fs.mkdirSync(contactsDir, { recursive: true });
  fs.writeFileSync(path.join(contactsDir, 'contacts.md'), formatContactsMd(contacts), 'utf8');
  ctx.exported.push({ category: 'contacts', count: contacts.length });
}

function writeCalendar(ctx: PhoneBackupExportContext, events: PhoneCalendarEvent[]): void {
  if (events.length === 0) return;
  ctx.browseData.calendar = events;
  const calendarDir = path.join(ctx.rootDir, 'calendar');
  fs.mkdirSync(calendarDir, { recursive: true });
  fs.writeFileSync(path.join(calendarDir, 'calendar.md'), formatCalendarMd(events), 'utf8');
  ctx.exported.push({ category: 'calendar', count: events.length });
}

function writeNotes(ctx: PhoneBackupExportContext, notes: PhoneNote[]): void {
  if (notes.length === 0) return;
  ctx.browseData.notes = notes;
  const notesDir = path.join(ctx.rootDir, 'notes');
  fs.mkdirSync(notesDir, { recursive: true });
  for (const note of notes) {
    const filePath = uniqueFilePath(
      notesDir,
      `${sanitizePathSegment(note.title || 'Untitled')}.md`,
    );
    fs.writeFileSync(filePath, formatNoteMd(note), 'utf8');
  }
  ctx.exported.push({ category: 'notes', count: notes.length });
}

function writeMail(ctx: PhoneBackupExportContext, emails: PhoneEmail[]): void {
  if (emails.length === 0) return;
  ctx.browseData.mail = emails;
  const mailDir = path.join(ctx.rootDir, 'mail');
  fs.mkdirSync(mailDir, { recursive: true });
  fs.writeFileSync(path.join(mailDir, 'mail.md'), formatMailMd(emails), 'utf8');
  ctx.exported.push({ category: 'mail', count: emails.length });
}

function writeBrowserHistory(ctx: PhoneBackupExportContext, entries: PhoneBrowserHistoryEntry[]): void {
  if (entries.length === 0) return;
  ctx.browseData.browserHistory = entries;
  const historyDir = path.join(ctx.rootDir, 'browser-history');
  fs.mkdirSync(historyDir, { recursive: true });
  fs.writeFileSync(
    path.join(historyDir, 'browser-history.md'),
    formatBrowserHistoryMd(entries),
    'utf8',
  );
  ctx.exported.push({ category: 'browser-history', count: entries.length });
}

export async function copyMediaBatch(
  photos: PhotoRecord[],
  destDir: string,
  mediaRelPrefix: string,
  ctx: PhoneBackupExportContext,
  categoryLabel?: string,
): Promise<{
  saved: number;
  failed: number;
  skippedDupes: number;
  files: PhoneBrowseMediaItem[];
}> {
  let saved = 0;
  let failed = 0;
  let skippedDupes = 0;
  const files: PhoneBrowseMediaItem[] = [];
  fs.mkdirSync(destDir, { recursive: true });

  const total = photos.length;
  let done = 0;

  for (const photo of photos) {
    throwIfCancelled(ctx);
    done++;
    if (categoryLabel && ctx.mode === 'merge' && (done % 25 === 0 || done === total)) {
      reportProgress(ctx, 'copying-media', done, Math.max(total, 1), `Copying ${categoryLabel}`);
    }

    const preserve = ctx.preserveAppleOriginalsOnExport !== false;
    const useBundle =
      preserve && (photo.isLivePhoto === true || !!photo.livePhotoCompanionId);

    if (useBundle) {
      try {
        const indexAdapter = { get: (id: string) => ctx.getPhoto(id) } as PhotoIndex;
        const claimed = new Set<string>();
        const nameFor = (name: string) => {
          let candidate = name;
          let n = 2;
          const ext = path.extname(name);
          const base = path.basename(name, ext);
          while (claimed.has(candidate.toLowerCase()) || fs.existsSync(path.join(destDir, candidate))) {
            candidate = `${base} (${n})${ext}`;
            n++;
          }
          claimed.add(candidate.toLowerCase());
          return candidate;
        };
        const paths = await copyAppleBundleToDir(photo, indexAdapter, destDir, {
          resolvePath: async (record) => {
            const location = ctx.getLocation(record.locationId);
            if (!location) throw new Error('Location not found.');
            return resolvePhotoDiskPath(record, location);
          },
          copyFile: async (from, to) => {
            await fs.promises.mkdir(path.dirname(to), { recursive: true });
            await fs.promises.copyFile(from, to);
          },
        }, nameFor);
        for (const absolutePath of paths) {
          saved++;
          files.push({
            fileName: path.basename(absolutePath),
            relativePath: path.posix.join(mediaRelPrefix, path.basename(absolutePath)),
          });
        }
      } catch {
        failed++;
      }
      continue;
    }

    if (ctx.dedup) {
      const result = await copyBackupPhotoDeduped(photo, destDir, ctx.dedup);
      if (result?.skipped) skippedDupes++;
      else if (result) {
        saved++;
        files.push({
          fileName: path.basename(result.absolutePath),
          relativePath: path.posix.join(mediaRelPrefix, path.basename(result.absolutePath)),
        });
      } else failed++;
      continue;
    }

    try {
      const location = ctx.getLocation(photo.locationId);
      const outPath = uniqueFilePath(destDir, photo.name);
      await copyBackupPhotoToDest(photo, location, outPath);
      saved++;
      files.push({
        fileName: path.basename(outPath),
        relativePath: path.posix.join(mediaRelPrefix, path.basename(outPath)),
      });
    } catch {
      failed++;
    }
  }

  if (!ctx.dedup) {
    ctx.media.saved += saved;
    ctx.media.failed += failed;
  }

  return { saved, failed, skippedDupes, files };
}

async function exportMediaCategory(
  ctx: PhoneBackupExportContext,
  source: 'camera' | 'music',
  category: 'camera-roll' | 'music',
): Promise<void> {
  let hasCategory = false;
  for (const loc of ctx.sources) {
    const caps = await ctx.phoneBrowser.getCapabilities(loc);
    if (caps.categories.includes(category)) hasCategory = true;
  }
  if (!hasCategory) return;

  const subdir = source === 'camera' ? 'camera-roll' : 'music';
  const destDir = path.join(ctx.rootDir, 'media', subdir);
  const mediaRelPrefix = `media/${subdir}`;
  let allPhotos: PhotoRecord[] = [];

  for (const location of ctx.sources) {
    allPhotos = allPhotos.concat(
      collectPhotosForLocation(
        ctx.getPhotosForLocation(location.id),
        source,
        ctx.preserveAppleOriginalsOnExport !== false,
      ),
    );
  }

  try {
    const result = await copyMediaBatch(
      allPhotos,
      destDir,
      mediaRelPrefix,
      ctx,
      source === 'camera' ? 'camera roll' : 'music',
    );
    if (source === 'camera') ctx.browseData.cameraRoll = result.files;
    else ctx.browseData.music = result.files;
    ctx.exported.push({ category, count: allPhotos.length });
  } catch (err) {
    ctx.errors.push({
      category,
      detail: err instanceof Error ? err.message : String(err),
    });
  }
}

export async function runCategoryPipeline(ctx: PhoneBackupExportContext): Promise<void> {
  if (ctx.mode === 'single') {
    await exportSingleMessages(ctx);
  } else {
    await exportMergedMessages(ctx);
  }

  throwIfCancelled(ctx);

  writeContacts(
    ctx,
    await collectDeduped(ctx, 'contacts', 'Merging contacts', (loc) => ctx.phoneBrowser.listContacts(loc), contactDedupKey),
  );

  writeCalendar(
    ctx,
    await collectDeduped(
      ctx,
      'calendar',
      'Merging calendar',
      (loc) => ctx.phoneBrowser.listCalendarEvents(loc, {}),
      calendarEventDedupKey,
    ),
  );

  writeNotes(
    ctx,
    await collectDeduped(ctx, 'notes', 'Merging notes', (loc) => ctx.phoneBrowser.listNotes(loc), noteDedupKey),
  );

  writeMail(
    ctx,
    await collectDeduped(ctx, 'mail', 'Merging mail', (loc) => ctx.phoneBrowser.listMail(loc), mailDedupKey),
  );

  writeBrowserHistory(
    ctx,
    await collectDeduped(
      ctx,
      'browser-history',
      'Merging browser history',
      (loc) => ctx.phoneBrowser.listBrowserHistory(loc),
      browserHistoryDedupKey,
    ),
  );

  await exportMediaCategory(ctx, 'camera', 'camera-roll');
  await exportMediaCategory(ctx, 'music', 'music');

  await exportAppSandboxes(ctx);
  await exportAppReaderChats(ctx, 'whatsapp');
  await exportAppReaderChats(ctx, 'telegram');
}
