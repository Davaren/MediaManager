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

function detectTelegramSchema(db: PhoneDb): 'cache4' | 'ios-postbox' | null {
  if (tableExists(db, 'messages_v2') && tableExists(db, 'dialogs')) {
    return 'cache4';
  }
  if (tableExists(db, 't19') && tableExists(db, 't8')) {
    return 'ios-postbox';
  }
  return null;
}

function readCache4Chats(db: PhoneDb, search?: string): PhoneAppChatSummary[] {
  const pattern = search?.trim() ? likePattern(search.trim()) : null;
  const hasName = columnExists(db, 'dialogs', 'name');

  const sql = pattern
    ? `SELECT d.did AS id,
              COALESCE(${hasName ? 'd.name' : 'NULL'}, CAST(d.did AS TEXT)) AS title,
              (SELECT MAX(m.date) FROM messages_v2 m WHERE m.uid = d.did) AS lastMessageAt,
              (SELECT m.message FROM messages_v2 m
               WHERE m.uid = d.did AND m.message LIKE ?
               ORDER BY m.date DESC LIMIT 1) AS preview
       FROM dialogs d
       WHERE ${hasName ? 'd.name LIKE ?' : 'CAST(d.did AS TEXT) LIKE ?'}
       ORDER BY lastMessageAt DESC`
    : `SELECT d.did AS id,
              COALESCE(${hasName ? 'd.name' : 'NULL'}, CAST(d.did AS TEXT)) AS title,
              (SELECT MAX(m.date) FROM messages_v2 m WHERE m.uid = d.did) AS lastMessageAt,
              (SELECT m.message FROM messages_v2 m
               WHERE m.uid = d.did
               ORDER BY m.date DESC LIMIT 1) AS preview
       FROM dialogs d
       ORDER BY lastMessageAt DESC`;

  const rows = (pattern ? db.prepare(sql).all(pattern, pattern) : db.prepare(sql).all()) as {
    id: number;
    title: string;
    lastMessageAt?: number;
    preview?: string;
  }[];

  return rows.map((r) => ({
    id: String(r.id),
    title: r.title || 'Chat',
    lastMessageAt: r.lastMessageAt ? r.lastMessageAt * 1000 : undefined,
    preview: r.preview ?? undefined,
  }));
}

function readCache4Messages(db: PhoneDb, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const uid = Number(query.chatId);

  let sql: string;
  let params: unknown[];

  if (query.beforeId != null) {
    const beforeMid = Number(query.beforeId);
    sql = `SELECT m.mid AS id, m.message AS text, m.date AS dateSec, m.out AS isFromMe
           FROM messages_v2 m
           WHERE m.uid = ? AND m.mid < ?
           ORDER BY m.mid DESC LIMIT ?`;
    params = [uid, beforeMid, limit + 1];
  } else {
    sql = `SELECT m.mid AS id, m.message AS text, m.date AS dateSec, m.out AS isFromMe
           FROM messages_v2 m
           WHERE m.uid = ?
           ORDER BY m.mid DESC LIMIT ?`;
    params = [uid, limit + 1];
  }

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    text?: string;
    dateSec?: number;
    isFromMe?: number;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  const messages: PhoneAppMessage[] = slice.reverse().map((r) => ({
    id: String(r.id),
    chatId: query.chatId,
    text: r.text ?? undefined,
    dateMs: r.dateSec ? r.dateSec * 1000 : 0,
    isFromMe: r.isFromMe === 1,
  }));

  return { messages, hasMore };
}

function readIosPostboxChats(db: PhoneDb, search?: string): PhoneAppChatSummary[] {
  const pattern = search?.trim() ? likePattern(search.trim()) : null;
  const sql = pattern
    ? `SELECT t8.Z_PK AS id,
              COALESCE(t8.ZTITLE, 'Chat') AS title,
              t8.ZLASTMESSAGEDATE AS lastMessageAt
       FROM t8
       WHERE t8.ZTITLE LIKE ?
       ORDER BY t8.ZLASTMESSAGEDATE DESC`
    : `SELECT t8.Z_PK AS id,
              COALESCE(t8.ZTITLE, 'Chat') AS title,
              t8.ZLASTMESSAGEDATE AS lastMessageAt
       FROM t8
       ORDER BY t8.ZLASTMESSAGEDATE DESC`;

  const rows = (pattern ? db.prepare(sql).all(pattern) : db.prepare(sql).all()) as {
    id: number;
    title: string;
    lastMessageAt?: number;
  }[];

  return rows.map((r) => ({
    id: String(r.id),
    title: r.title || 'Chat',
    lastMessageAt: r.lastMessageAt ? Math.round(r.lastMessageAt * 1000) : undefined,
  }));
}

function readIosPostboxMessages(db: PhoneDb, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const chatId = Number(query.chatId);
  const hasText = columnExists(db, 't19', 'ZTEXT');

  let sql: string;
  let params: unknown[];

  if (query.beforeId != null) {
    const beforeId = Number(query.beforeId);
    sql = hasText
      ? `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZDATE AS dateSec, m.ZISSENT AS isFromMe
         FROM t19 m
         WHERE m.ZPEER = ? AND m.Z_PK < ?
         ORDER BY m.Z_PK DESC LIMIT ?`
      : `SELECT m.Z_PK AS id, m.ZDATE AS dateSec, m.ZISSENT AS isFromMe
         FROM t19 m
         WHERE m.ZPEER = ? AND m.Z_PK < ?
         ORDER BY m.Z_PK DESC LIMIT ?`;
    params = [chatId, beforeId, limit + 1];
  } else {
    sql = hasText
      ? `SELECT m.Z_PK AS id, m.ZTEXT AS text, m.ZDATE AS dateSec, m.ZISSENT AS isFromMe
         FROM t19 m
         WHERE m.ZPEER = ?
         ORDER BY m.Z_PK DESC LIMIT ?`
      : `SELECT m.Z_PK AS id, m.ZDATE AS dateSec, m.ZISSENT AS isFromMe
         FROM t19 m
         WHERE m.ZPEER = ?
         ORDER BY m.Z_PK DESC LIMIT ?`;
    params = [chatId, limit + 1];
  }

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    text?: string;
    dateSec?: number;
    isFromMe?: number;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;

  const messages: PhoneAppMessage[] = slice.reverse().map((r) => ({
    id: String(r.id),
    chatId: query.chatId,
    text: r.text ?? undefined,
    dateMs: r.dateSec ? Math.round(r.dateSec * 1000) : 0,
    isFromMe: r.isFromMe === 1,
  }));

  return { messages, hasMore };
}

export function readTelegramChats(dbPath: string, search?: string): PhoneAppChatSummary[] {
  const db = openReadonlyDatabase(dbPath);
  try {
    const schema = detectTelegramSchema(db);
    if (schema === 'cache4') return readCache4Chats(db, search);
    if (schema === 'ios-postbox') return readIosPostboxChats(db, search);
    return [];
  } finally {
    db.close();
  }
}

export function readTelegramMessages(dbPath: string, query: PhoneAppMessagesQuery): PhoneAppMessagesResult {
  const db = openReadonlyDatabase(dbPath);
  try {
    const schema = detectTelegramSchema(db);
    if (schema === 'cache4') return readCache4Messages(db, query);
    if (schema === 'ios-postbox') return readIosPostboxMessages(db, query);
    return { messages: [], hasMore: false };
  } finally {
    db.close();
  }
}

export function isTelegramDb(dbPath: string): boolean {
  const db = openReadonlyDatabase(dbPath);
  try {
    return detectTelegramSchema(db) != null;
  } finally {
    db.close();
  }
}

export const TELEGRAM_DB_CANDIDATES = [
  'cache4.db',
  'files/cache4.db',
  'postbox/db/db_sqlite',
  'db/db_sqlite',
];
