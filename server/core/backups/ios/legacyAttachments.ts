import * as path from 'path';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import type { PhoneMessageAttachment } from '../../../../src/shared/types';

const ATTACHMENT_GUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/gi;

function toBuffer(raw: unknown): Buffer | null {
  if (raw == null) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  if (typeof raw === 'string') return Buffer.from(raw, 'binary');
  return null;
}

/** Extract attachment GUIDs embedded in legacy madrid_attachmentInfo blobs. */
export function extractLegacyAttachmentGuids(raw: unknown): string[] {
  const buf = toBuffer(raw);
  if (!buf || buf.length === 0) return [];
  const seen = new Set<string>();
  for (const match of buf.toString('utf8').matchAll(ATTACHMENT_GUID_RE)) {
    seen.add(match[0].toUpperCase());
  }
  return [...seen];
}

function isMediaMime(mime?: string | null): boolean {
  if (!mime) return false;
  return mime.startsWith('image/') || mime.startsWith('video/');
}

function isMediaFileName(name?: string | null): boolean {
  if (!name) return false;
  return /\.(jpe?g|png|gif|heic|heif|mov|mp4|m4v|webp)$/i.test(name);
}

export function readLegacyMessageAttachments(
  db: ReadonlyDb,
  messageId: number,
  madridAttachmentInfo?: unknown,
): PhoneMessageAttachment[] {
  const attachments: PhoneMessageAttachment[] = [];

  try {
    const pieceRows = db
      .prepare(
        `SELECT ROWID AS attachment_id, content_type AS mime_type, content_loc AS file_name
         FROM msg_pieces
         WHERE message_id = ?`,
      )
      .all(messageId) as {
      attachment_id: number;
      mime_type?: string;
      file_name?: string;
    }[];

    for (const row of pieceRows) {
      if (!isMediaMime(row.mime_type) && !isMediaFileName(row.file_name)) continue;
      const normalizedPath = row.file_name?.replace(/\\/g, '/');
      attachments.push({
        attachmentId: row.attachment_id,
        fileName: normalizedPath ? path.basename(normalizedPath) : undefined,
        storagePath: normalizedPath?.includes('Library/SMS/Attachments/')
          ? normalizedPath
          : undefined,
        mimeType: row.mime_type ?? undefined,
      });
    }
  } catch {
    // msg_pieces not present on all legacy schemas
  }

  if (madridAttachmentInfo) {
    for (const guid of extractLegacyAttachmentGuids(madridAttachmentInfo)) {
      try {
        const row = db
          .prepare(
            `SELECT ROWID AS attachment_id, filename, mime_type
             FROM madrid_attachment
             WHERE attachment_guid = ? OR filename LIKE ?`,
          )
          .get(guid, `%${guid}%`) as
          | { attachment_id: number; filename?: string; mime_type?: string }
          | undefined;
        if (!row) continue;
        const normalizedFilename = row.filename?.replace(/\\/g, '/');
        attachments.push({
          attachmentId: row.attachment_id,
          fileName: normalizedFilename ? path.basename(normalizedFilename) : undefined,
          storagePath: normalizedFilename ?? undefined,
          mimeType: row.mime_type ?? undefined,
        });
      } catch {
        // madrid_attachment not present
      }
    }
  }

  return attachments;
}
