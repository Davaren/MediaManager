import { openReadonlyDatabase } from '../../../../sqlite/readonlyDb';
import type {
  PhoneCalendarEvent,
  PhoneCalendarQuery,
  PhoneCategory,
  PhoneChatSummary,
  PhoneContact,
  PhoneEmail,
  PhoneMessage,
  PhoneMessagesQuery,
  PhoneMessagesResult,
  PhoneNote,
} from '../../../../../src/shared/types';
import { tableExists, columnExists, fetchGroupedByKey, type PhoneDb } from '../dbUtils';
import { pickSchemaHandler, type PhoneSchemaHandler } from '../types';

function isBugleDb(db: PhoneDb): boolean {
  return tableExists(db, 'conversation') && tableExists(db, 'parts');
}

function likePattern(search: string): string {
  return `%${search.replace(/[%_]/g, (c) => `\\${c}`)}%`;
}

function readBugleChats(db: PhoneDb, search?: string): PhoneChatSummary[] {
  if (search?.trim()) {
    const pattern = likePattern(search.trim());
    const rows = db
      .prepare(
        `SELECT DISTINCT c._id AS id,
                COALESCE(c.name, 'Conversation') AS title,
                c.sort_timestamp AS last_date,
                COALESCE(
                  (SELECT p.text FROM parts p
                   JOIN messages m ON m._id = p.message_id
                   WHERE m.conversation_id = c._id AND p.text LIKE ?
                   ORDER BY m.received_timestamp DESC LIMIT 1),
                  c.snippet_text
                ) AS preview
         FROM conversation c
         LEFT JOIN messages m ON m.conversation_id = c._id
         LEFT JOIN parts p ON p.message_id = m._id
         WHERE c.name LIKE ? OR c.snippet_text LIKE ? OR p.text LIKE ?
         ORDER BY c.sort_timestamp DESC`,
      )
      .all(pattern, pattern, pattern, pattern) as {
      id: number;
      title: string;
      last_date?: number;
      preview?: string;
    }[];
    return rows.map((r) => ({
      id: r.id,
      title: r.title || 'Unknown',
      lastMessageAt: r.last_date ? (r.last_date > 1e12 ? r.last_date : r.last_date * 1000) : undefined,
      preview: r.preview ?? undefined,
    }));
  }

  const rows = db
    .prepare(
      `SELECT c._id AS id,
              COALESCE(c.name, 'Conversation') AS title,
              c.sort_timestamp AS last_date,
              c.snippet_text AS preview
       FROM conversation c
       ORDER BY c.sort_timestamp DESC`,
    )
    .all() as { id: number; title: string; last_date?: number; preview?: string }[];

  return rows.map((r) => ({
    id: r.id,
    title: r.title || 'Unknown',
    lastMessageAt: r.last_date ? (r.last_date > 1e12 ? r.last_date : r.last_date * 1000) : undefined,
    preview: r.preview ?? undefined,
  }));
}

function getBugleSelfParticipantId(db: PhoneDb): number | null {
  if (tableExists(db, 'participants') && columnExists(db, 'participants', 'is_self')) {
    const row = db
      .prepare('SELECT _id FROM participants WHERE is_self = 1 LIMIT 1')
      .get() as { _id?: number } | undefined;
    if (row?._id !== undefined) return row._id;
  }
  if (tableExists(db, 'conversation') && columnExists(db, 'conversation', 'self_id')) {
    const row = db
      .prepare('SELECT self_id FROM conversation WHERE self_id IS NOT NULL LIMIT 1')
      .get() as { self_id?: number } | undefined;
    if (row?.self_id !== undefined) return row.self_id;
  }
  return null;
}

function readBugleMessages(db: PhoneDb, query: PhoneMessagesQuery): PhoneMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const selfId = getBugleSelfParticipantId(db);
  let sql = `SELECT m._id AS id, m.conversation_id AS chat_id, m.received_timestamp AS date,
                    (SELECT GROUP_CONCAT(p.text, char(10)) FROM parts p WHERE p.message_id = m._id) AS text,
                    m.sender_id
             FROM messages m
             WHERE m.conversation_id = ?`;
  const params: number[] = [query.chatId];
  if (query.beforeId !== undefined) {
    sql += ` AND m._id < ?`;
    params.push(query.beforeId);
  }
  sql += ` ORDER BY m.received_timestamp DESC, m._id DESC LIMIT ?`;
  params.push(limit + 1);

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    chat_id: number;
    text?: string;
    date: number;
    sender_id?: number;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const messages: PhoneMessage[] = slice.map((r) => ({
    id: r.id,
    chatId: r.chat_id,
    text: r.text?.trim() || undefined,
    dateMs: r.date > 1e12 ? r.date : r.date * 1000,
    isFromMe:
      selfId !== null
        ? r.sender_id === selfId
        : r.sender_id === 1 || r.sender_id === 0,
  }));
  messages.reverse();
  return { messages, hasMore };
}

function readMmsChats(db: PhoneDb, search?: string): PhoneChatSummary[] {
  if (!tableExists(db, 'threads')) return [];
  const pattern = search?.trim() ? likePattern(search.trim()) : null;
  let rows: { id: number; title: string; last_date?: number; preview?: string }[];

  if (pattern) {
    rows = db
      .prepare(
        `SELECT DISTINCT t._id AS id,
                COALESCE(t.name, t.recipient_ids, 'Thread') AS title,
                (SELECT MAX(p.date) FROM pdu p WHERE p.thread_id = t._id) AS last_date,
                COALESCE(
                  (SELECT p.body FROM pdu p
                   WHERE p.thread_id = t._id AND p.body LIKE ?
                   ORDER BY p.date DESC LIMIT 1),
                  (SELECT p.body FROM pdu p WHERE p.thread_id = t._id ORDER BY p.date DESC LIMIT 1)
                ) AS preview
         FROM threads t
         LEFT JOIN pdu p ON p.thread_id = t._id
         WHERE COALESCE(t.name, t.recipient_ids, '') LIKE ?
            OR p.body LIKE ?
         ORDER BY last_date DESC`,
      )
      .all(pattern, pattern, pattern) as typeof rows;
  } else {
    rows = db
      .prepare(
        `SELECT t._id AS id,
                COALESCE(t.name, t.recipient_ids, 'Thread') AS title,
                (SELECT MAX(p.date) FROM pdu p WHERE p.thread_id = t._id) AS last_date,
                (SELECT p.body FROM pdu p WHERE p.thread_id = t._id ORDER BY p.date DESC LIMIT 1) AS preview
         FROM threads t
         ORDER BY last_date DESC`,
      )
      .all() as typeof rows;
  }

  return rows.map((r) => ({
    id: r.id,
    title: r.title || 'Unknown',
    lastMessageAt: r.last_date ? (r.last_date > 1e12 ? r.last_date : r.last_date * 1000) : undefined,
    preview: r.preview ?? undefined,
  }));
}

function readTelephonyChats(db: PhoneDb, search?: string): PhoneChatSummary[] {
  if (!tableExists(db, 'sms')) return [];
  const pattern = search?.trim() ? likePattern(search.trim()) : null;
  let rows: { id: number; title: string; last_date?: number; preview?: string }[];

  if (pattern) {
    rows = db
      .prepare(
        `SELECT DISTINCT thread_id AS id,
                COALESCE(address, 'Thread') AS title,
                MAX(date) AS last_date,
                (SELECT body FROM sms s2 WHERE s2.thread_id = sms.thread_id ORDER BY date DESC LIMIT 1) AS preview
         FROM sms
         WHERE body LIKE ? OR address LIKE ?
         GROUP BY thread_id
         ORDER BY last_date DESC`,
      )
      .all(pattern, pattern) as typeof rows;
  } else {
    rows = db
      .prepare(
        `SELECT thread_id AS id,
                COALESCE(address, 'Thread') AS title,
                MAX(date) AS last_date,
                (SELECT body FROM sms s2 WHERE s2.thread_id = sms.thread_id ORDER BY date DESC LIMIT 1) AS preview
         FROM sms
         GROUP BY thread_id
         ORDER BY last_date DESC`,
      )
      .all() as typeof rows;
  }

  return rows.map((r) => ({
    id: r.id,
    title: r.title || 'Unknown',
    lastMessageAt: r.last_date ? (r.last_date > 1e12 ? r.last_date : r.last_date * 1000) : undefined,
    preview: r.preview ?? undefined,
  }));
}

function readTelephonyMessages(db: PhoneDb, query: PhoneMessagesQuery): PhoneMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  let sql = `SELECT _id AS id, thread_id AS chat_id, body AS text, date, type, address AS handle
             FROM sms WHERE thread_id = ?`;
  const params: number[] = [query.chatId];
  if (query.beforeId !== undefined) {
    sql += ` AND _id < ?`;
    params.push(query.beforeId);
  }
  sql += ` ORDER BY date DESC, _id DESC LIMIT ?`;
  params.push(limit + 1);

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    chat_id: number;
    text?: string;
    date: number;
    type: number;
    handle?: string;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const messages: PhoneMessage[] = slice.map((r) => ({
    id: r.id,
    chatId: r.chat_id,
    text: r.text ?? undefined,
    dateMs: r.date > 1e12 ? r.date : r.date * 1000,
    isFromMe: r.type === 2,
    handle: r.handle,
  }));
  messages.reverse();
  return { messages, hasMore };
}

const androidSmsChatHandlers: PhoneSchemaHandler<string | undefined, PhoneChatSummary[]>[] = [
  {
    id: 'bugle',
    canHandle: isBugleDb,
    read: (db, search) => readBugleChats(db, search),
  },
  {
    id: 'mms',
    canHandle: (db) => tableExists(db, 'threads'),
    read: (db, search) => readMmsChats(db, search),
  },
  {
    id: 'telephony',
    canHandle: (db) => tableExists(db, 'sms') && !tableExists(db, 'threads'),
    read: (db, search) => readTelephonyChats(db, search),
  },
];

export function detectAndroidSmsSchema(dbPath: string): string | null {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
  try {
    const handler = pickSchemaHandler(androidSmsChatHandlers, db);
    return handler?.id ?? null;
  } finally {
    db.close();
  }
}

export function readAndroidChats(dbPath: string, search?: string): PhoneChatSummary[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    const handler = pickSchemaHandler(androidSmsChatHandlers, db);
    return handler ? handler.read(db, search) : [];
  } finally {
    db.close();
  }
}

function readMmsMessages(db: PhoneDb, query: PhoneMessagesQuery): PhoneMessagesResult {
    const hasAddr = tableExists(db, 'addr');
    const hasPart = tableExists(db, 'part');
    const limit = Math.min(query.limit ?? 50, 200);

    let sql = `SELECT p._id AS id, p.thread_id AS chat_id, p.body AS text, p.date, p.msg_box FROM pdu p
               WHERE p.thread_id = ?`;
    const params: number[] = [query.chatId];
    if (query.beforeId !== undefined) {
      sql += ` AND p._id < ?`;
      params.push(query.beforeId);
    }
    sql += ` ORDER BY p.date DESC, p._id DESC LIMIT ?`;
    params.push(limit + 1);

    const rows = db.prepare(sql).all(...params) as {
      id: number;
      chat_id: number;
      text?: string;
      date: number;
      msg_box: number;
    }[];

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;
    const messageIds = slice.map((r) => r.id);

    // Batch the per-message addr/part lookups into one chunked query each.
    const addrByMessage = hasAddr
      ? fetchGroupedByKey<{ msg_id: number; address: string }>(
          db,
          messageIds,
          (placeholders) =>
            `SELECT msg_id, address FROM addr WHERE type IN (137, 151) AND msg_id IN (${placeholders})`,
          'msg_id',
        )
      : new Map<number | string, { msg_id: number; address: string }[]>();

    const partsByMessage = hasPart
      ? fetchGroupedByKey<{ mid: number; attachment_id: number; mime_type?: string; filename?: string }>(
          db,
          messageIds,
          (placeholders) =>
            `SELECT mid, _id AS attachment_id, ct AS mime_type, _data AS filename FROM part WHERE mid IN (${placeholders})`,
          'mid',
        )
      : new Map<number | string, { mid: number; attachment_id: number; mime_type?: string; filename?: string }[]>();

    const messages: PhoneMessage[] = slice.map((r) => {
      const handle = hasAddr ? addrByMessage.get(r.id)?.[0]?.address : undefined;
      const msg: PhoneMessage = {
        id: r.id,
        chatId: r.chat_id,
        text: r.text ?? undefined,
        dateMs: r.date > 1e12 ? r.date : r.date * 1000,
        isFromMe: r.msg_box === 1,
        handle,
      };
      const parts = partsByMessage.get(r.id);
      if (parts && parts.length > 0) {
        msg.attachments = parts.map((p) => ({
          attachmentId: p.attachment_id,
          fileName: p.filename,
          mimeType: p.mime_type,
        }));
      }
      return msg;
    });

    messages.reverse();
  return { messages, hasMore };
}

const androidSmsMessageHandlers: PhoneSchemaHandler<PhoneMessagesQuery, PhoneMessagesResult>[] = [
  {
    id: 'bugle',
    canHandle: isBugleDb,
    read: (db, query) => readBugleMessages(db, query),
  },
  {
    id: 'mms',
    canHandle: (db) => tableExists(db, 'pdu'),
    read: (db, query) => readMmsMessages(db, query),
  },
  {
    id: 'telephony',
    canHandle: (db) => tableExists(db, 'sms') && !tableExists(db, 'pdu'),
    read: (db, query) => readTelephonyMessages(db, query),
  },
];

export function readAndroidMessages(dbPath: string, query: PhoneMessagesQuery): PhoneMessagesResult {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return { messages: [], hasMore: false };
  }

  try {
    const handler = pickSchemaHandler(androidSmsMessageHandlers, db);
    return handler ? handler.read(db, query) : { messages: [], hasMore: false };
  } finally {
    db.close();
  }
}

export function readAndroidContacts(dbPath: string, search?: string): PhoneContact[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (!tableExists(db, 'raw_contacts') || !tableExists(db, 'data')) return [];
    const rows = db
      .prepare(
        `SELECT rc._id AS id,
                GROUP_CONCAT(CASE WHEN d.mimetype='vnd.android.cursor.item/name' THEN d.data1 END) AS name,
                GROUP_CONCAT(CASE WHEN d.mimetype='vnd.android.cursor.item/phone_v2' THEN d.data1 END, ',') AS phones,
                GROUP_CONCAT(CASE WHEN d.mimetype='vnd.android.cursor.item/email_v2' THEN d.data1 END, ',') AS emails,
                GROUP_CONCAT(CASE WHEN d.mimetype='vnd.android.cursor.item/organization' THEN d.data1 END) AS org
         FROM raw_contacts rc
         LEFT JOIN data d ON d.raw_contact_id = rc._id
         GROUP BY rc._id`,
      )
      .all() as { id: number; name?: string; phones?: string; emails?: string; org?: string }[];

    let filtered = rows;
    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      filtered = rows.filter(
        (r) =>
          (r.name ?? '').toLowerCase().includes(q) ||
          (r.phones ?? '').toLowerCase().includes(q) ||
          (r.emails ?? '').toLowerCase().includes(q),
      );
    }

    return filtered.map((r) => ({
      id: String(r.id),
      displayName: r.name?.split(',')[0]?.trim() || 'Unknown',
      phones: r.phones ? r.phones.split(',').filter(Boolean) : undefined,
      emails: r.emails ? r.emails.split(',').filter(Boolean) : undefined,
      organization: r.org?.split(',')[0] ?? undefined,
    }));
  } finally {
    db.close();
  }
}

export function readAndroidCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (!tableExists(db, 'Events')) return [];
    let sql = `SELECT _id AS id, title, dtstart, dtend, eventLocation, description, allDay FROM Events WHERE 1=1`;
    const params: number[] = [];
    if (query.startMs !== undefined) {
      sql += ` AND dtstart >= ?`;
      params.push(query.startMs);
    }
    if (query.endMs !== undefined) {
      sql += ` AND dtstart <= ?`;
      params.push(query.endMs);
    }
    sql += ` ORDER BY dtstart ASC LIMIT 500`;
    const rows = db.prepare(sql).all(...params) as {
      id: number;
      title?: string;
      dtstart: number;
      dtend?: number;
      eventLocation?: string;
      description?: string;
      allDay?: number;
    }[];
    return rows.map((r) => ({
      id: String(r.id),
      title: r.title ?? 'Untitled',
      startMs: r.dtstart,
      endMs: r.dtend,
      location: r.eventLocation ?? undefined,
      notes: r.description ?? undefined,
      allDay: r.allDay === 1,
    }));
  } finally {
    db.close();
  }
}

export function readAndroidNotes(dbPath: string, search?: string): PhoneNote[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (tableExists(db, 'tree_entity')) {
      const hasSearchableText = tableExists(db, 'searchable_text');
      const hasBodyCol = columnExists(db, 'tree_entity', 'body');
      let sql = `SELECT te._id AS id, te.title, te.user_edited_timestamp AS mod`;
      if (hasBodyCol) sql += `, te.body`;
      else if (hasSearchableText) sql += `, st.content AS body`;
      sql += ` FROM tree_entity te`;
      if (hasSearchableText && !hasBodyCol) {
        sql += ` LEFT JOIN searchable_text st ON st.entity_id = te._id`;
      }
      sql += ` WHERE te.type = 1 ORDER BY te.user_edited_timestamp DESC LIMIT 500`;

      let rows = db.prepare(sql).all() as { id: string; title?: string; mod?: number; body?: string }[];
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            (r.title ?? '').toLowerCase().includes(q) ||
            (r.body ?? '').toLowerCase().includes(q),
        );
      }
      return rows.map((r) => ({
        id: r.id,
        title: r.title ?? 'Untitled',
        body: r.body ?? undefined,
        modifiedMs: r.mod,
      }));
    }
    if (tableExists(db, 'note')) {
      let rows = db
        .prepare('SELECT _id AS id, title, content FROM note ORDER BY _id DESC LIMIT 500')
        .all() as { id: number; title?: string; content?: string }[];
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            (r.title ?? '').toLowerCase().includes(q) || (r.content ?? '').toLowerCase().includes(q),
        );
      }
      return rows.map((r) => ({
        id: String(r.id),
        title: r.title ?? 'Untitled',
        body: r.content ?? undefined,
      }));
    }
    return [];
  } finally {
    db.close();
  }
}

export function readAndroidMail(dbPath: string, search?: string): PhoneEmail[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    type MailRow = {
      id: number;
      subject?: string;
      sender?: string;
      to_addrs?: string;
      date_sent?: number;
      summary?: string;
    };
    let rows: MailRow[] = [];

    if (tableExists(db, 'Message')) {
      const hasTo = columnExists(db, 'Message', 'toList');
      rows = db
        .prepare(
          hasTo
            ? `SELECT _id AS id, subject, fromAddress AS sender, toList AS to_addrs,
                      dateReceived AS date_sent, snippet AS summary
               FROM Message ORDER BY dateReceived DESC LIMIT 500`
            : `SELECT _id AS id, subject, fromAddress AS sender, dateReceived AS date_sent, snippet AS summary
               FROM Message ORDER BY dateReceived DESC LIMIT 500`,
        )
        .all() as MailRow[];
    } else if (tableExists(db, 'messages')) {
      const hasTo = columnExists(db, 'messages', 'toList');
      rows = db
        .prepare(
          hasTo
            ? `SELECT _id AS id, subject, fromAddress AS sender, toList AS to_addrs,
                      dateReceived AS date_sent, snippet AS summary
               FROM messages ORDER BY dateReceived DESC LIMIT 500`
            : `SELECT _id AS id, subject, fromAddress AS sender, dateReceived AS date_sent, snippet AS summary
               FROM messages ORDER BY dateReceived DESC LIMIT 500`,
        )
        .all() as MailRow[];
    } else if (tableExists(db, 'message')) {
      rows = db
        .prepare(
          `SELECT _id AS id, subject, fromAddress AS sender, dateReceived AS date_sent, snippet AS summary
           FROM message ORDER BY dateReceived DESC LIMIT 500`,
        )
        .all() as MailRow[];
    }

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          (r.subject ?? '').toLowerCase().includes(q) ||
          (r.sender ?? '').toLowerCase().includes(q) ||
          (r.to_addrs ?? '').toLowerCase().includes(q) ||
          (r.summary ?? '').toLowerCase().includes(q),
      );
    }
    return rows.map((r) => ({
      id: String(r.id),
      subject: r.subject ?? '(No subject)',
      from: r.sender ?? undefined,
      to: r.to_addrs ?? undefined,
      dateMs: r.date_sent,
      preview: r.summary ?? undefined,
    }));
  } finally {
    db.close();
  }
}

export function androidAvailableCategories(
  dbPaths: Partial<
    Record<
      'sms' | 'contacts' | 'calendar' | 'notes' | 'mail' | 'call-history' | 'voicemail' | 'browser-history',
      string | null
    >
  >,
  indexHasMedia?: { mail?: boolean; music?: boolean; camera?: boolean },
): PhoneCategory[] {
  const cats: PhoneCategory[] = [];
  if (dbPaths.sms) cats.push('messages');
  if (dbPaths.contacts) cats.push('contacts');
  if (dbPaths.calendar) cats.push('calendar');
  if (dbPaths.notes) cats.push('notes');
  if (dbPaths['call-history']) cats.push('calls');
  if (dbPaths.voicemail || dbPaths['call-history']) cats.push('voicemail');
  if (dbPaths['browser-history']) cats.push('browser-history');
  if (dbPaths.mail) cats.push('mail');
  if (indexHasMedia?.music) cats.push('music');
  if (indexHasMedia?.camera) cats.push('camera-roll');
  return cats;
}

export { readAndroidCallHistory } from '../../../phone/calls/readers';
export { readAndroidVoicemail } from '../../../phone/voicemail/readers';
