import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import type {
  PhoneAppChatSummary,
  PhoneAppMessage,
  PhoneAppMessagesQuery,
  PhoneAppMessagesResult,
} from '../../../../../src/shared/types';
import { columnExists, tableExists, type PhoneDb } from '../../handlers/phone/dbUtils';

function likePattern(search: string): string {
  return `%${search.replace(/[%_]/g, (c) => `\\${c}`)}%`;
}

function detectWhatsAppSchema(db: PhoneDb): 'ios-chatstorage' | 'android-msgstore' | null {
  if (tableExists(db, 'ZWACHATSESSION') && tableExists(db, 'ZWAMESSAGE')) {
    return 'ios-chatstorage';
  }
  if (tableExists(db, 'message') && tableExists(db, 'chat')) {
    return 'android-msgstore';
  }
  return null;
}

function readIosWhatsAppChats(db: PhoneDb, search?: string): PhoneAppChatSummary[] {
  const hasPartner = columnExists(db, 'ZWACHATSESSION', 'ZPARTNERNAME');
  const nameCol = hasPartner ? 'ZPARTNERNAME' : 'ZCONTACTJID';
  const pattern = search?.trim() ? likePattern(search.trim()) : null;

  const sql = pattern
    ? `SELECT s.Z_PK AS id,
              COALESCE(s.${nameCol}, s.ZCONTACTJID, 'Chat') AS title,
              s.ZLASTMESSAGEDATE AS lastMessageAt,
              (SELECT m.ZTEXT FROM ZWAMESSAGE m
               WHERE m.ZCHATSESSION = s.Z_PK AND m.ZTEXT LIKE ?
               ORDER BY m.ZMESSAGEDATE DESC LIMIT 1) AS preview
       FROM ZWACHATSESSION s
       WHERE s.${nameCol} LIKE ? OR s.ZCONTACTJID LIKE ?
       ORDER BY s.ZLASTMESSAGEDATE DESC`
    : `SELECT s.Z_PK AS id,
              COALESCE(s.${nameCol}, s.ZCONTACTJID, 'Chat') AS title,
              s.ZLASTMESSAGEDATE AS lastMessageAt,
              (SELECT m.ZTEXT FROM ZWAMESSAGE m
               WHERE m.ZCHATSESSION = s.Z_PK
               ORDER BY m.ZMESSAGEDATE DESC LIMIT 1) AS preview
       FROM ZWACHATSESSION s
       ORDER BY s.ZLASTMESSAGEDATE DESC`;

  const rows = (pattern
    ? db.prepare(sql).all(pattern, pattern, pattern)
    : db.prepare(sql).all()) as {
    id: number;
    title: string;
    lastMessageAt?: number;
    preview?: string;
  }[];

  return rows.map((r) => ({
    id: String(r.id),
    title: r.title || 'Chat',
    lastMessageAt: r.lastMessageAt ? Math.round(r.lastMessageAt * 1000) : undefined,
    preview: r.preview ?? undefined,
  }));
}

function readAndroidWhatsAppChats(db: PhoneDb, search?: string): PhoneAppChatSummary[] {
  const pattern = search?.trim() ? likePattern(search.trim()) : null;
  const sql = pattern
    ? `SELECT c._id AS id,
              COALESCE(c.subject, 'Chat') AS title,
              c.timestamp AS lastMessageAt,
              (SELECT m.data FROM message m
               WHERE m.chat_row_id = c._id AND m.data LIKE ?
               ORDER BY m.timestamp DESC LIMIT 1) AS preview
       FROM chat c
       WHERE c.subject LIKE ?
       ORDER BY c.timestamp DESC`
    : `SELECT c._id AS id,
              COALESCE(c.subject, 'Chat') AS title,
              c.timestamp AS lastMessageAt,
              (SELECT m.data FROM message m
               WHERE m.chat_row_id = c._id
               ORDER BY m.timestamp DESC LIMIT 1) AS preview
       FROM chat c
       ORDER BY c.timestamp DESC`;

  const rows = (pattern ? db.prepare(sql).all(pattern, pattern) : db.prepare(sql).all()) as {
    id: number;
    title: string;
    lastMessageAt?: number;
    preview?: string;
  }[];

  return rows.map((r) => ({
    id: String(r.id),
    title: r.title || 'Chat',
    lastMessageAt: r.lastMessageAt,
    preview: r.preview ?? undefined,
  }));
}

function readIosWhatsAppMessages(db: PhoneDb, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const chatId = Number(query.chatId);
  const hasMedia = tableExists(db, 'ZWAMEDIAITEM');

  let sql: string;
  let params: unknown[];

  if (query.beforeId != null) {
    const beforeId = Number(query.beforeId);
    sql = hasMedia
      ? `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZMESSAGEDATE AS dateSec, m.ZISFROMME AS isFromMe,
                mi.ZMEDIAURL AS mediaUrl, mi.ZFILEPATH AS filePath
         FROM ZWAMESSAGE m
         LEFT JOIN ZWAMEDIAITEM mi ON mi.Z_PK = m.ZMEDIAITEM
         WHERE m.ZCHATSESSION = ? AND m.Z_PK < ?
         ORDER BY m.Z_PK DESC LIMIT ?`
      : `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZMESSAGEDATE AS dateSec, m.ZISFROMME AS isFromMe
         FROM ZWAMESSAGE m
         WHERE m.ZCHATSESSION = ? AND m.Z_PK < ?
         ORDER BY m.Z_PK DESC LIMIT ?`;
    params = [chatId, beforeId, limit + 1];
  } else {
    sql = hasMedia
      ? `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZMESSAGEDATE AS dateSec, m.ZISFROMME AS isFromMe,
                mi.ZMEDIAURL AS mediaUrl, mi.ZFILEPATH AS filePath
         FROM ZWAMESSAGE m
         LEFT JOIN ZWAMEDIAITEM mi ON mi.Z_PK = m.ZMEDIAITEM
         WHERE m.ZCHATSESSION = ?
         ORDER BY m.Z_PK DESC LIMIT ?`
      : `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZMESSAGEDATE AS dateSec, m.ZISFROMME AS isFromMe
         FROM ZWAMESSAGE m
         WHERE m.ZCHATSESSION = ?
         ORDER BY m.Z_PK DESC LIMIT ?`;
    params = [chatId, limit + 1];
  }

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    text?: string;
    dateSec?: number;
    isFromMe?: number;
    mediaUrl?: string;
    filePath?: string;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  const messages: PhoneAppMessage[] = slice.reverse().map((r) => ({
    id: String(r.id),
    chatId: query.chatId,
    text: r.text ?? undefined,
    dateMs: r.dateSec ? Math.round(r.dateSec * 1000) : 0,
    isFromMe: r.isFromMe === 1,
    attachments:
      r.filePath || r.mediaUrl
        ? [
            {
              attachmentId: String(r.id),
              fileName: r.filePath?.split('/').pop() ?? r.mediaUrl?.split('/').pop(),
              storagePath: r.filePath ?? r.mediaUrl,
              relativePath: r.filePath ?? undefined,
            },
          ]
        : undefined,
  }));

  return { messages, hasMore };
}

function readAndroidWhatsAppMessages(db: PhoneDb, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const chatId = Number(query.chatId);
  const hasMedia = tableExists(db, 'message_media');

  let sql: string;
  let params: unknown[];

  if (query.beforeId != null) {
    const beforeId = Number(query.beforeId);
    sql = hasMedia
      ? `SELECT m._id AS id, m.data AS text, m.timestamp AS dateMs, m.key_from_me AS isFromMe,
                mm.file_path AS filePath, mm.media_name AS mediaName
         FROM message m
         LEFT JOIN message_media mm ON mm.message_row_id = m._id
         WHERE m.chat_row_id = ? AND m._id < ?
         ORDER BY m._id DESC LIMIT ?`
      : `SELECT m._id AS id, m.data AS text, m.timestamp AS dateMs, m.key_from_me AS isFromMe
         FROM message m
         WHERE m.chat_row_id = ? AND m._id < ?
         ORDER BY m._id DESC LIMIT ?`;
    params = [chatId, beforeId, limit + 1];
  } else {
    sql = hasMedia
      ? `SELECT m._id AS id, m.data AS text, m.timestamp AS dateMs, m.key_from_me AS isFromMe,
                mm.file_path AS filePath, mm.media_name AS mediaName
         FROM message m
         LEFT JOIN message_media mm ON mm.message_row_id = m._id
         WHERE m.chat_row_id = ?
         ORDER BY m._id DESC LIMIT ?`
      : `SELECT m._id AS id, m.data AS text, m.timestamp AS dateMs, m.key_from_me AS isFromMe
         FROM message m
         WHERE m.chat_row_id = ?
         ORDER BY m._id DESC LIMIT ?`;
    params = [chatId, limit + 1];
  }

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    text?: string;
    dateMs?: number;
    isFromMe?: number;
    filePath?: string;
    mediaName?: string;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  const messages: PhoneAppMessage[] = slice.reverse().map((r) => ({
    id: String(r.id),
    chatId: query.chatId,
    text: r.text ?? undefined,
    dateMs: r.dateMs ?? 0,
    isFromMe: r.isFromMe === 1,
    attachments:
      r.filePath || r.mediaName
        ? [
            {
              attachmentId: String(r.id),
              fileName: r.mediaName ?? r.filePath?.split('/').pop(),
              storagePath: r.filePath,
              relativePath: r.filePath ?? undefined,
            },
          ]
        : undefined,
  }));

  return { messages, hasMore };
}

export function readWhatsAppChats(dbPath: string, search?: string): PhoneAppChatSummary[] {
  const db = openReadonlyDatabase(dbPath);
  try {
    const schema = detectWhatsAppSchema(db);
    if (schema === 'ios-chatstorage') return readIosWhatsAppChats(db, search);
    if (schema === 'android-msgstore') return readAndroidWhatsAppChats(db, search);
    return [];
  } finally {
    db.close();
  }
}

export function readWhatsAppMessages(dbPath: string, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const db = openReadonlyDatabase(dbPath);
  try {
    const schema = detectWhatsAppSchema(db);
    if (schema === 'ios-chatstorage') return readIosWhatsAppMessages(db, query);
    if (schema === 'android-msgstore') return readAndroidWhatsAppMessages(db, query);
    return { messages: [], hasMore: false };
  } finally {
    db.close();
  }
}

export function isWhatsAppDb(dbPath: string): boolean {
  const db = openReadonlyDatabase(dbPath);
  try {
    return detectWhatsAppSchema(db) != null;
  } finally {
    db.close();
  }
}

export const WHATSAPP_DB_CANDIDATES = [
  'ChatStorage.sqlite',
  'msgstore.db',
  'db/msgstore.db',
  'databases/msgstore.db',
];
