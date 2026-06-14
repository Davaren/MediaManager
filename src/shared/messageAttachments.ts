import { mediaKind } from '../shared/mediaKind';
import type { PhoneMessage, PhoneMessageAttachment } from '../shared/types';

export type MessageMediaKind = 'image' | 'video' | 'audio';

export interface MessageMediaItem {
  photoId?: string;
  messageId: number;
  dateMs: number;
  fileName?: string;
  mimeType?: string;
  kind: MessageMediaKind;
}

const MEDIA_FILE_RE =
  /\.(jpe?g|png|gif|heic|heif|mov|mp4|m4v|webm|mkv|webp|mp3|m4a|aac|wav|ogg|opus|flac|wma|aiff?|alac)$/i;

function fileNameFromAttachment(att: PhoneMessageAttachment): string {
  return att.fileName ?? att.storagePath?.split(/[/\\]/).pop() ?? '';
}

export function attachmentMediaKind(att: PhoneMessageAttachment): MessageMediaKind | null {
  if (att.mimeType?.startsWith('image/')) return 'image';
  if (att.mimeType?.startsWith('video/')) return 'video';
  if (att.mimeType?.startsWith('audio/')) return 'audio';

  const name = fileNameFromAttachment(att);
  const ext = name.includes('.') ? `.${name.split('.').pop()}` : '';
  if (ext) {
    const kind = mediaKind(ext);
    if (kind === 'video' || kind === 'audio') return kind;
    if (MEDIA_FILE_RE.test(name)) return 'image';
  }

  if (att.photoId) return 'image';
  return null;
}

export function isMediaAttachment(att: PhoneMessageAttachment): boolean {
  return attachmentMediaKind(att) !== null;
}

export function collectConversationMedia(messages: PhoneMessage[]): MessageMediaItem[] {
  const items: MessageMediaItem[] = [];
  for (const msg of messages) {
    if (!msg.attachments) continue;
    for (const att of msg.attachments) {
      const kind = attachmentMediaKind(att);
      if (!kind) continue;
      items.push({
        photoId: att.photoId,
        messageId: msg.id,
        dateMs: msg.dateMs,
        fileName: att.fileName ?? (fileNameFromAttachment(att) || undefined),
        mimeType: att.mimeType,
        kind,
      });
    }
  }
  items.sort((a, b) => b.dateMs - a.dateMs);
  return items;
}
