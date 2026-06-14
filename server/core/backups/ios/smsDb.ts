import * as path from 'path';
import type { BackupMediaSource } from '../../../../src/shared/types';
import { openReadonlyDatabase } from '../../sqlite/readonlyDb';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';

export interface SmsAttachmentMeta {
  relativePath: string;
  transferName?: string;
  dateMs?: number;
  handle?: string;
  isFromMe?: boolean;
  messageId?: number;
  chatId?: number;
  attachmentId?: number;
}

export function normalizeAttachmentPath(filename: string): string {
  let p = filename.replace(/\\/g, '/');
  const markers = ['Library/SMS/Attachments/', 'private/var/mobile/Library/SMS/Attachments/'];
  for (const marker of markers) {
    const idx = p.indexOf(marker);
    if (idx >= 0) return p.substring(idx);
  }
  if (p.startsWith('~/')) return p.substring(2);
  return p;
}

export function iosMessageDateToMs(raw: number | null | undefined): number | undefined {
  if (raw === undefined || raw === null) return undefined;
  const n = Number(raw);
  if (n > 1e15) return Math.floor(n / 1e6) + Date.UTC(2001, 0, 1);
  if (n > 1e9) return n * 1000;
  return n * 1000 + Date.UTC(2001, 0, 1);
}

export function loadSmsAttachmentMeta(smsDbPath: string): Map<string, SmsAttachmentMeta> {
  const result = new Map<string, SmsAttachmentMeta>();
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(smsDbPath);
  } catch {
    return result;
  }

  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const tableNames = new Set(tables.map((t) => t.name));
    if (!tableNames.has('attachment')) return result;

    const hasJoin = tableNames.has('message_attachment_join');
    const hasMessage = tableNames.has('message');
    const hasHandle = tableNames.has('handle');
    const hasChatJoin = tableNames.has('chat_message_join');

    let rows: {
      attachment_id?: number;
      message_id?: number;
      chat_id?: number;
      filename: string;
      transfer_name?: string;
      mime_type?: string;
      date?: number;
      is_from_me?: number;
      handle?: string;
    }[];

    if (hasJoin && hasMessage) {
      const chatSelect = hasChatJoin ? ', cmj.chat_id AS chat_id' : ', NULL AS chat_id';
      const chatJoin = hasChatJoin
        ? ' LEFT JOIN chat_message_join cmj ON cmj.message_id = m.ROWID'
        : '';
      const sql = hasHandle
        ? `SELECT a.ROWID AS attachment_id, m.ROWID AS message_id, a.filename, a.transfer_name, a.mime_type,
                  m.date, m.is_from_me, h.id AS handle${chatSelect}
           FROM attachment a
           JOIN message_attachment_join maj ON maj.attachment_id = a.ROWID
           JOIN message m ON m.ROWID = maj.message_id
           LEFT JOIN handle h ON h.ROWID = m.handle_id${chatJoin}
           WHERE a.mime_type LIKE 'image/%' OR a.mime_type LIKE 'video/%'
              OR a.filename GLOB '*.{jpg,jpeg,png,gif,heic,heif,mov,mp4,m4v}'`
        : `SELECT a.ROWID AS attachment_id, m.ROWID AS message_id, a.filename, a.transfer_name, a.mime_type,
                  m.date, m.is_from_me, NULL AS handle${chatSelect}
           FROM attachment a
           JOIN message_attachment_join maj ON maj.attachment_id = a.ROWID
           JOIN message m ON m.ROWID = maj.message_id${chatJoin}
           WHERE a.mime_type LIKE 'image/%' OR a.mime_type LIKE 'video/%'
              OR a.filename GLOB '*.{jpg,jpeg,png,gif,heic,heif,mov,mp4,m4v}'`;
      rows = db.prepare(sql).all() as typeof rows;
    } else {
      rows = db
        .prepare(
          `SELECT ROWID AS attachment_id, filename, transfer_name, mime_type,
                  NULL AS date, NULL AS is_from_me, NULL AS handle, NULL AS message_id, NULL AS chat_id
           FROM attachment
           WHERE mime_type LIKE 'image/%' OR mime_type LIKE 'video/%'`,
        )
        .all() as typeof rows;
    }

    for (const row of rows) {
      if (!row.filename) continue;
      const relativePath = normalizeAttachmentPath(row.filename);
      result.set(relativePath, {
        relativePath,
        transferName: row.transfer_name ?? undefined,
        dateMs: iosMessageDateToMs(row.date),
        handle: row.handle ?? undefined,
        isFromMe: row.is_from_me === 1,
        messageId: row.message_id ?? undefined,
        chatId: row.chat_id ?? undefined,
        attachmentId: row.attachment_id ?? undefined,
      });
    }
  } finally {
    db.close();
  }

  return result;
}

export function enrichMessageName(
  relativePath: string,
  meta: SmsAttachmentMeta | undefined,
  source: BackupMediaSource,
): { name: string; mtimeMs?: number } {
  if (source !== 'messages' || !meta) {
    return { name: path.basename(relativePath) };
  }
  const base = meta.transferName?.trim() || path.basename(relativePath);
  const prefix = meta.handle ? `Messages-${meta.handle}-` : 'Messages-';
  return {
    name: `${prefix}${base}`,
    mtimeMs: meta.dateMs,
  };
}
