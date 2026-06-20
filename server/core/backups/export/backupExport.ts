import type { HashStore } from '../../../../src/shared/hashStore.types';
import type {
  ManagedLocation,
  PhoneChatSummary,
  PhoneMessage,
  PhotoRecord,
} from '../../../../src/shared/types';
import type { PhoneBrowserService } from '../phone/service';
import type { MediaDedupContext } from './mediaDedup';
import { copyMessageAttachments } from './attachments';
import { fetchAllMessages, collectPhotosForLocation, copyMediaBatch } from './categoryPipeline';
import { formatConversationMd, type AttachmentRef } from './markdown';
import { uniqueDirPath } from './sanitize';
import * as fs from 'fs';
import * as path from 'path';

export { fetchAllMessages, collectPhotosForLocation, copyMediaBatch } from './categoryPipeline';

export interface ExportedChatData {
  chat: PhoneChatSummary;
  chatDirName: string;
  messages: PhoneMessage[];
  attachmentRefs: Map<string, AttachmentRef[]>;
}

export async function exportChat(
  phoneBrowser: PhoneBrowserService,
  location: ManagedLocation,
  chat: PhoneChatSummary,
  messagesDir: string,
  getLocation: (locationId: string) => ManagedLocation | undefined,
  getPhoto: (photoId: string) => PhotoRecord | undefined,
  dedup?: MediaDedupContext,
): Promise<ExportedChatData> {
  const chatDir = uniqueDirPath(messagesDir, chat.title);
  fs.mkdirSync(chatDir, { recursive: true });
  const chatDirName = path.basename(chatDir);

  const messages = await fetchAllMessages(phoneBrowser, location, chat.id);
  const attachmentsDir = path.join(chatDir, 'attachments');
  const attachmentRefs = new Map<string, AttachmentRef[]>();

  for (const msg of messages) {
    if (!msg.attachments?.length) continue;
    const refs = await copyMessageAttachments(
      msg,
      attachmentsDir,
      getPhoto,
      getLocation,
      location.id,
      dedup,
    );
    if (refs.length > 0) attachmentRefs.set(String(msg.id), refs);
  }

  const md = formatConversationMd(chat, messages, attachmentRefs);
  fs.writeFileSync(path.join(chatDir, 'conversation.md'), md, 'utf8');

  return { chat, chatDirName, messages, attachmentRefs };
}
