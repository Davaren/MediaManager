import type { ReadonlyDb } from '../../../../sqlite/readonlyDb';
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
import { iosMessageDateToMs } from '../../../ios/smsDb';
import { readLegacyMessageAttachments } from '../../../ios/legacyAttachments';
import { likePattern, resolveIosMessageText } from '../../../ios/messageText';
import { columnExists, coreDataDateToMs, fetchGroupedByKey, filterBySearch, tableExists } from '../dbUtils';
import { iosContactHasAvatar } from '../../../phone/contactAvatar';
import { pickSchemaHandler, type PhoneSchemaHandler } from '../types';

function messageTextMatchSql(db: ReadonlyDb, alias: string): string {
  const parts = [`${alias}.text LIKE ?`];
  if (columnExists(db, 'message', 'attributedBody')) {
    parts.push(`${alias}.attributedBody LIKE ?`);
  }
  return `(${parts.join(' OR ')})`;
}

function messageMatchBindParams(db: ReadonlyDb, search: string): unknown[] {
  const pattern = likePattern(search.trim());
  const params: unknown[] = [pattern];
  if (columnExists(db, 'message', 'attributedBody')) params.push(pattern);
  return params;
}

function readLegacyIosChats(db: ReadonlyDb, search?: string): PhoneChatSummary[] {
  const hasAttributedBody = columnExists(db, 'message', 'attributedBody');
  const chats: PhoneChatSummary[] = [];

  const resolvePreview = (text?: string, attributedBody?: unknown): string | undefined =>
    resolveIosMessageText({ text, attributedBody });

  if (search?.trim() && tableExists(db, 'message')) {
    const match = messageTextMatchSql(db, 'm');
    const bind = messageMatchBindParams(db, search);
    const titleLike = likePattern(search.trim());

    if (tableExists(db, 'msg_group')) {
      const smsRows = db
        .prepare(
          `SELECT DISTINCT g.ROWID AS id,
                  COALESCE(
                    (SELECT m.address FROM message m WHERE m.group_id = g.ROWID ORDER BY m.date DESC LIMIT 1),
                    'Unknown'
                  ) AS title,
                  (SELECT MAX(m.date) FROM message m WHERE m.group_id = g.ROWID) AS last_date
           FROM msg_group g
           WHERE EXISTS (
             SELECT 1 FROM message m WHERE m.group_id = g.ROWID AND ${match}
           ) OR g.ROWID IN (
             SELECT m.group_id FROM message m
             WHERE m.address LIKE ? AND m.group_id IS NOT NULL
           )
           ORDER BY last_date IS NULL, last_date DESC`,
        )
        .all(...bind, titleLike) as { id: number; title: string; last_date?: number }[];
      for (const r of smsRows) {
        const previewRow = db
          .prepare(
            `SELECT text, ${hasAttributedBody ? 'attributedBody' : 'NULL AS attributedBody'}
             FROM message WHERE group_id = ? AND ${match}
             ORDER BY date DESC LIMIT 1`,
          )
          .get(r.id, ...bind) as { text?: string; attributedBody?: unknown } | undefined;
        chats.push({
          id: r.id,
          title: r.title || 'Unknown',
          lastMessageAt: iosMessageDateToMs(r.last_date),
          preview: previewRow ? resolvePreview(previewRow.text, previewRow.attributedBody) : undefined,
        });
      }
    }

    if (tableExists(db, 'madrid_chat')) {
      const imRows = db
        .prepare(
          `SELECT DISTINCT c.ROWID AS id,
                  c.chat_identifier AS chat_identifier,
                  COALESCE(c.chat_identifier, c.room_name, 'Unknown') AS title,
                  (SELECT MAX(m.date) FROM message m WHERE m.madrid_handle = c.chat_identifier) AS last_date
           FROM madrid_chat c
           WHERE EXISTS (
             SELECT 1 FROM message m
             WHERE m.madrid_handle = c.chat_identifier AND ${match}
           ) OR COALESCE(c.chat_identifier, c.room_name, '') LIKE ?
           ORDER BY last_date IS NULL, last_date DESC`,
        )
        .all(...bind, titleLike) as {
        id: number;
        chat_identifier?: string;
        title: string;
        last_date?: number;
      }[];
      for (const r of imRows) {
        const previewRow = r.chat_identifier
          ? (db
              .prepare(
                `SELECT text, ${hasAttributedBody ? 'attributedBody' : 'NULL AS attributedBody'}
                 FROM message WHERE madrid_handle = ? AND ${match}
                 ORDER BY date DESC LIMIT 1`,
              )
              .get(r.chat_identifier, ...bind) as { text?: string; attributedBody?: unknown } | undefined)
          : undefined;
        chats.push({
          id: -r.id,
          title: r.title || 'Unknown',
          lastMessageAt: iosMessageDateToMs(r.last_date),
          preview: previewRow ? resolvePreview(previewRow.text, previewRow.attributedBody) : undefined,
        });
      }
    }

    return chats;
  }

  if (tableExists(db, 'msg_group') && tableExists(db, 'message')) {
    const smsRows = db
      .prepare(
        `SELECT g.ROWID AS id,
                COALESCE(
                  (SELECT m.address FROM message m WHERE m.group_id = g.ROWID ORDER BY m.date DESC LIMIT 1),
                  'Unknown'
                ) AS title,
                (SELECT MAX(m.date) FROM message m WHERE m.group_id = g.ROWID) AS last_date,
                (SELECT m.text FROM message m WHERE m.group_id = g.ROWID ORDER BY m.date DESC LIMIT 1) AS preview
         FROM msg_group g
         ORDER BY last_date IS NULL, last_date DESC`,
      )
      .all() as { id: number; title: string; last_date?: number; preview?: string }[];
    chats.push(
      ...smsRows.map((r) => ({
        id: r.id,
        title: r.title || 'Unknown',
        lastMessageAt: iosMessageDateToMs(r.last_date),
        preview: r.preview ?? undefined,
      })),
    );
  }

  if (tableExists(db, 'madrid_chat') && tableExists(db, 'message')) {
    const imRows = db
      .prepare(
        `SELECT c.ROWID AS id,
                COALESCE(c.chat_identifier, c.room_name, 'Unknown') AS title,
                (SELECT MAX(m.date) FROM message m WHERE m.madrid_handle = c.chat_identifier) AS last_date,
                (SELECT m.text FROM message m WHERE m.madrid_handle = c.chat_identifier ORDER BY m.date DESC LIMIT 1) AS preview
         FROM madrid_chat c
         ORDER BY last_date IS NULL, last_date DESC`,
      )
      .all() as { id: number; title: string; last_date?: number; preview?: string }[];
    chats.push(
      ...imRows.map((r) => ({
        id: -r.id,
        title: r.title || 'Unknown',
        lastMessageAt: iosMessageDateToMs(r.last_date),
        preview: r.preview ?? undefined,
      })),
    );
  }

  return filterBySearch(chats, search);
}

function readLegacyIosMessages(db: ReadonlyDb, query: PhoneMessagesQuery): PhoneMessagesResult {
  const limit = Math.min(query.limit ?? 50, 200);
  const hasMadridAttachmentInfo = columnExists(db, 'message', 'madrid_attachmentInfo');
  let sql: string;
  const params: (number | string)[] = [];

  if (query.chatId < 0) {
    const chatId = -query.chatId;
    const chat = db
      .prepare('SELECT chat_identifier FROM madrid_chat WHERE ROWID = ?')
      .get(chatId) as { chat_identifier?: string } | undefined;
    if (!chat?.chat_identifier) return { messages: [], hasMore: false };
    sql = `SELECT ROWID AS id, text, date, flags, madrid_handle AS handle`;
    if (columnExists(db, 'message', 'attributedBody')) sql += `, attributedBody`;
    if (hasMadridAttachmentInfo) sql += `, madrid_attachmentInfo`;
    sql += ` FROM message WHERE madrid_handle = ?`;
    params.push(chat.chat_identifier);
  } else {
    sql = `SELECT ROWID AS id, text, date, flags, address AS handle`;
    if (columnExists(db, 'message', 'attributedBody')) sql += `, attributedBody`;
    if (hasMadridAttachmentInfo) sql += `, madrid_attachmentInfo`;
    sql += ` FROM message WHERE group_id = ?`;
    params.push(query.chatId);
  }

  if (query.beforeId !== undefined) {
    sql += ` AND ROWID < ?`;
    params.push(query.beforeId);
  }
  sql += ` ORDER BY date DESC, ROWID DESC LIMIT ?`;
  params.push(limit + 1);

  const rows = db.prepare(sql).all(...params) as {
    id: number;
    text?: string;
    date: number;
    flags: number;
    handle?: string;
    attributedBody?: unknown;
    madrid_attachmentInfo?: unknown;
  }[];

  const hasMore = rows.length > limit;
  const slice = hasMore ? rows.slice(0, limit) : rows;
  const messages: PhoneMessage[] = slice.map((r) => {
    const attachments = readLegacyMessageAttachments(db, r.id, r.madrid_attachmentInfo);
    const msg: PhoneMessage = {
      id: r.id,
      chatId: query.chatId,
      text: resolveIosMessageText(r),
      dateMs: iosMessageDateToMs(r.date) ?? 0,
      isFromMe: (r.flags & 1) === 1,
      handle: r.handle ?? undefined,
    };
    if (attachments.length > 0) msg.attachments = attachments;
    return msg;
  });
  messages.reverse();
  return { messages, hasMore };
}

function chatTitleExpression(db: ReadonlyDb): string {
  const parts: string[] = [];
  if (columnExists(db, 'chat', 'display_name')) parts.push("NULLIF(TRIM(c.display_name), '')");
  if (columnExists(db, 'chat', 'room_name')) {
    parts.push(`CASE WHEN c.room_name NOT LIKE 'chat%' THEN NULLIF(TRIM(c.room_name), '') END`);
  }
  if (columnExists(db, 'chat', 'chat_identifier')) {
    parts.push(
      `CASE WHEN c.chat_identifier NOT LIKE 'chat%' THEN NULLIF(TRIM(c.chat_identifier), '') END`,
    );
  }
  if (tableExists(db, 'chat_handle_join') && tableExists(db, 'handle')) {
    parts.push(
      `(SELECT GROUP_CONCAT(h.id, ', ')
        FROM chat_handle_join chj
        JOIN handle h ON h.ROWID = chj.handle_id
        WHERE chj.chat_id = c.ROWID)`,
    );
  }
  if (columnExists(db, 'chat', 'room_name')) {
    parts.push("NULLIF(TRIM(c.room_name), '')");
  }
  if (columnExists(db, 'chat', 'chat_identifier')) {
    parts.push("NULLIF(TRIM(c.chat_identifier), '')");
  }
  parts.push("'Unknown'");
  return `COALESCE(${parts.join(', ')})`;
}

function readModernIosChats(db: ReadonlyDb, search?: string): PhoneChatSummary[] {
  const hasChatJoin = tableExists(db, 'chat_message_join');
  const hasMessage = tableExists(db, 'message');
  const titleExpr = chatTitleExpression(db);

  if (search?.trim() && hasChatJoin && hasMessage) {
      const match = messageTextMatchSql(db, 'm');
      const bind = messageMatchBindParams(db, search);
      const titleLike = likePattern(search.trim());
      const hasAttributedBody = columnExists(db, 'message', 'attributedBody');
      const previewSelect = hasAttributedBody
        ? `(SELECT m.text FROM chat_message_join cmj3
             JOIN message m ON m.ROWID = cmj3.message_id
             WHERE cmj3.chat_id = c.ROWID AND ${match}
             ORDER BY m.date DESC LIMIT 1) AS preview,
           (SELECT m.attributedBody FROM chat_message_join cmj3
             JOIN message m ON m.ROWID = cmj3.message_id
             WHERE cmj3.chat_id = c.ROWID AND ${match}
             ORDER BY m.date DESC LIMIT 1) AS preview_body`
        : `(SELECT m.text FROM chat_message_join cmj3
             JOIN message m ON m.ROWID = cmj3.message_id
             WHERE cmj3.chat_id = c.ROWID AND ${match}
             ORDER BY m.date DESC LIMIT 1) AS preview,
           NULL AS preview_body`;

      const sql = `SELECT DISTINCT c.ROWID AS id,
                          ${titleExpr} AS title,
                          (SELECT MAX(m.date) FROM chat_message_join cmj2
                             JOIN message m ON m.ROWID = cmj2.message_id
                             WHERE cmj2.chat_id = c.ROWID AND ${match}) AS last_date,
                          ${previewSelect}
                   FROM chat c
                   WHERE EXISTS (
                     SELECT 1 FROM chat_message_join cmj
                     JOIN message m ON m.ROWID = cmj.message_id
                     WHERE cmj.chat_id = c.ROWID AND ${match}
                   ) OR ${titleExpr} LIKE ?
                   ORDER BY last_date IS NULL, last_date DESC`;

      const params = [...bind, ...bind, ...bind, ...(hasAttributedBody ? bind : []), titleLike];
      const rows = db.prepare(sql).all(...params) as {
        id: number;
        title: string;
        last_date?: number;
        preview?: string;
        preview_body?: unknown;
      }[];

      return rows.map((r) => ({
        id: r.id,
        title: r.title || 'Unknown',
        lastMessageAt: iosMessageDateToMs(r.last_date),
        preview: resolveIosMessageText({ text: r.preview, attributedBody: r.preview_body }),
      }));
    }

    let sql = `SELECT c.ROWID AS id,
                      ${titleExpr} AS title`;
    if (hasChatJoin && hasMessage) {
      sql += `, (SELECT MAX(m.date) FROM chat_message_join cmj
                  JOIN message m ON m.ROWID = cmj.message_id
                  WHERE cmj.chat_id = c.ROWID) AS last_date,
                (SELECT m.text FROM chat_message_join cmj
                  JOIN message m ON m.ROWID = cmj.message_id
                  WHERE cmj.chat_id = c.ROWID
                  ORDER BY m.date DESC LIMIT 1) AS preview`;
    } else {
      sql += `, NULL AS last_date, NULL AS preview`;
    }
    sql += ` FROM chat c ORDER BY last_date IS NULL, last_date DESC`;

    let rows = db.prepare(sql).all() as {
      id: number;
      title: string;
      last_date?: number;
      preview?: string;
    }[];

    rows = filterBySearch(rows, search);
    return rows.map((r) => ({
      id: r.id,
      title: r.title || 'Unknown',
      lastMessageAt: iosMessageDateToMs(r.last_date),
    preview: r.preview ?? undefined,
  }));
}

const iosSmsChatHandlers: PhoneSchemaHandler<string | undefined, PhoneChatSummary[]>[] = [
  {
    id: 'modern',
    canHandle: (db) => tableExists(db, 'chat'),
    read: (db, search) => readModernIosChats(db, search),
  },
  {
    id: 'legacy',
    canHandle: (db) =>
      !tableExists(db, 'chat') &&
      (tableExists(db, 'msg_group') || tableExists(db, 'madrid_chat')),
    read: (db, search) => readLegacyIosChats(db, search),
  },
];

export function detectIosSmsSchema(dbPath: string): string | null {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
  try {
    const chatHandler = pickSchemaHandler(iosSmsChatHandlers, db);
    return chatHandler?.id ?? null;
  } finally {
    db.close();
  }
}

export function readIosChats(dbPath: string, search?: string): PhoneChatSummary[] {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    const handler = pickSchemaHandler(iosSmsChatHandlers, db);
    return handler ? handler.read(db, search) : [];
  } finally {
    db.close();
  }
}

function readModernIosMessages(db: ReadonlyDb, query: PhoneMessagesQuery): PhoneMessagesResult {
  const hasHandle = tableExists(db, 'handle');
  const hasAttachment = tableExists(db, 'attachment') && tableExists(db, 'message_attachment_join');
    const hasTransferName = hasAttachment && columnExists(db, 'attachment', 'transfer_name');
    const hasAttachmentFilename = hasAttachment && columnExists(db, 'attachment', 'filename');
    const hasAttachmentMimeType = hasAttachment && columnExists(db, 'attachment', 'mime_type');
    const hasCacheAttachmentsCol = columnExists(db, 'message', 'cache_has_attachments');
    const hasAttributedBody = columnExists(db, 'message', 'attributedBody');
    const limit = Math.min(query.limit ?? 50, 200);

    let sql = `SELECT m.ROWID AS id, cmj.chat_id AS chat_id, m.text, m.date, m.is_from_me`;
    if (hasAttributedBody) sql += `, m.attributedBody`;
    if (hasHandle) sql += `, h.id AS handle`;
    else sql += `, NULL AS handle`;
    if (hasCacheAttachmentsCol) sql += `, m.cache_has_attachments`;
    sql += ` FROM message m
             JOIN chat_message_join cmj ON cmj.message_id = m.ROWID
             LEFT JOIN handle h ON h.ROWID = m.handle_id
             WHERE cmj.chat_id = ?`;
    const params: number[] = [query.chatId];
    if (query.beforeId !== undefined) {
      sql += ` AND m.ROWID < ?`;
      params.push(query.beforeId);
    }
    sql += ` ORDER BY m.date DESC, m.ROWID DESC LIMIT ?`;
    params.push(limit + 1);

    const rows = db.prepare(sql).all(...params) as {
      id: number;
      chat_id: number;
      text?: string;
      date: number;
      is_from_me: number;
      handle?: string;
      cache_has_attachments?: number;
      attributedBody?: unknown;
    }[];

    const hasMore = rows.length > limit;
    const slice = hasMore ? rows.slice(0, limit) : rows;

    // Resolve attachments for the whole page in one chunked query instead of one per message.
    type IosAttachmentRow = {
      message_id: number;
      attachment_id: number;
      transfer_name?: string;
      mime_type?: string;
      filename?: string;
    };
    let attachmentsByMessage = new Map<number | string, IosAttachmentRow[]>();
    if (hasAttachment) {
      const attachmentMessageIds = slice
        .filter((r) => !hasCacheAttachmentsCol || r.cache_has_attachments === 1)
        .map((r) => r.id);
      const attCols =
        `${hasTransferName ? 'a.transfer_name' : 'NULL AS transfer_name'}, ` +
        `${hasAttachmentMimeType ? 'a.mime_type' : 'NULL AS mime_type'}, ` +
        `${hasAttachmentFilename ? 'a.filename' : 'NULL AS filename'}`;
      attachmentsByMessage = fetchGroupedByKey<IosAttachmentRow>(
        db,
        attachmentMessageIds,
        (placeholders) =>
          `SELECT maj.message_id AS message_id, a.ROWID AS attachment_id, ${attCols}
           FROM attachment a
           JOIN message_attachment_join maj ON maj.attachment_id = a.ROWID
           WHERE maj.message_id IN (${placeholders})`,
        'message_id',
      );
    }

    const messages: PhoneMessage[] = slice.map((r) => {
      const msg: PhoneMessage = {
        id: r.id,
        chatId: r.chat_id,
        text: resolveIosMessageText(r),
        dateMs: iosMessageDateToMs(r.date) ?? 0,
        isFromMe: r.is_from_me === 1,
        handle: r.handle ?? undefined,
      };
      const attRows = attachmentsByMessage.get(r.id);
      if (attRows && attRows.length > 0) {
        msg.attachments = attRows.map((a) => ({
          attachmentId: a.attachment_id,
          fileName: a.transfer_name ?? a.filename?.split(/[/\\]/).pop(),
          mimeType: a.mime_type,
          storagePath: a.filename ?? undefined,
        }));
      }
      return msg;
    });

    messages.reverse();
  return { messages, hasMore };
}

const iosSmsMessageHandlers: PhoneSchemaHandler<PhoneMessagesQuery, PhoneMessagesResult>[] = [
  {
    id: 'modern',
    canHandle: (db) => tableExists(db, 'message') && tableExists(db, 'chat_message_join'),
    read: (db, query) => readModernIosMessages(db, query),
  },
  {
    id: 'legacy',
    canHandle: (db) => tableExists(db, 'message') && !tableExists(db, 'chat_message_join'),
    read: (db, query) => readLegacyIosMessages(db, query),
  },
];

export function readIosMessages(dbPath: string, query: PhoneMessagesQuery): PhoneMessagesResult {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return { messages: [], hasMore: false };
  }

  try {
    const handler = pickSchemaHandler(iosSmsMessageHandlers, db);
    return handler ? handler.read(db, query) : { messages: [], hasMore: false };
  } finally {
    db.close();
  }
}

export function readIosContacts(dbPath: string, search?: string): PhoneContact[] {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (tableExists(db, 'ZABCDRECORD')) {
      return readZabcdIosContacts(db, search);
    }
    if (tableExists(db, 'ABPerson')) {
      return readAbPersonIosContacts(db, search);
    }
    return [];
  } finally {
    db.close();
  }
}

export function detectIosContactsSchema(dbPath: string): string | null {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return null;
  }
  try {
    if (tableExists(db, 'ZABCDRECORD')) return 'zabcd';
    if (tableExists(db, 'ABPerson')) return 'abperson';
    return null;
  } finally {
    db.close();
  }
}

function readZabcdIosContacts(db: ReadonlyDb, search?: string): PhoneContact[] {
  const hasPhone = tableExists(db, 'ZABCDPHONENUMBER');
  const hasEmail = tableExists(db, 'ZABCDEMAILADDRESS');
  let rows = db
    .prepare(
      `SELECT Z_PK AS id,
              TRIM(COALESCE(ZFIRSTNAME, '') || ' ' || COALESCE(ZLASTNAME, '')) AS name,
              ZORGANIZATION AS org
       FROM ZABCDRECORD
       WHERE ZCONTACTINDEX IS NOT NULL OR ZFIRSTNAME IS NOT NULL OR ZLASTNAME IS NOT NULL`,
    )
    .all() as { id: number; name: string; org?: string }[];

  if (search?.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter(
      (r) => r.name.toLowerCase().includes(q) || (r.org ?? '').toLowerCase().includes(q),
    );
  }

  return rows.map((r) => {
    const phones: string[] = [];
    const emails: string[] = [];
    if (hasPhone) {
      const phoneRows = db
        .prepare('SELECT ZFULLNUMBER FROM ZABCDPHONENUMBER WHERE ZOWNER = ?')
        .all(r.id) as { ZFULLNUMBER?: string }[];
      for (const p of phoneRows) {
        if (p.ZFULLNUMBER) phones.push(p.ZFULLNUMBER);
      }
    }
    if (hasEmail) {
      const emailRows = db
        .prepare('SELECT ZADDRESS FROM ZABCDEMAILADDRESS WHERE ZOWNER = ?')
        .all(r.id) as { ZADDRESS?: string }[];
      for (const e of emailRows) {
        if (e.ZADDRESS) emails.push(e.ZADDRESS);
      }
    }
    return {
      id: String(r.id),
      displayName: r.name.trim() || 'Unknown',
      phones: phones.length ? phones : undefined,
      emails: emails.length ? emails : undefined,
      organization: r.org ?? undefined,
      hasAvatar: iosContactHasAvatar(db, r.id),
    };
  });
}

function readAbPersonIosContacts(db: ReadonlyDb, search?: string): PhoneContact[] {
  let sql = `SELECT p.ROWID AS id,
                    TRIM(COALESCE(p.First, '') || ' ' || COALESCE(p.Last, '')) AS name,
                    p.Organization AS org
             FROM ABPerson p`;
  let rows = db.prepare(sql).all() as { id: number; name: string; org?: string }[];
  if (search?.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter(
      (r) => r.name.toLowerCase().includes(q) || (r.org ?? '').toLowerCase().includes(q),
    );
  }
  return rows.map((r) => {
    const phones: string[] = [];
    const emails: string[] = [];
    if (tableExists(db, 'ABMultiValue')) {
      const mv = db
        .prepare('SELECT property, value FROM ABMultiValue WHERE record_id = ?')
        .all(r.id) as { property: number; value: string }[];
      for (const v of mv) {
        if (v.property === 3) phones.push(v.value);
        if (v.property === 4) emails.push(v.value);
      }
    }
    return {
      id: String(r.id),
      displayName: r.name.trim() || 'Unknown',
      phones: phones.length ? phones : undefined,
      emails: emails.length ? emails : undefined,
      organization: r.org ?? undefined,
      hasAvatar: iosContactHasAvatar(db, r.id),
    };
  });
}

function calendarDateToMs(raw: number, usesCoreDataEpoch: boolean): number {
  return usesCoreDataEpoch ? coreDataDateToMs(raw) ?? 0 : iosMessageDateToMs(raw) ?? 0;
}

export function readIosCalendar(dbPath: string, query: PhoneCalendarQuery): PhoneCalendarEvent[] {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (!tableExists(db, 'CalendarItem')) return [];

    const usesLocationJoin = columnExists(db, 'CalendarItem', 'location_id');
    const hasInlineLocation = columnExists(db, 'CalendarItem', 'location');
    const locationSelect = hasInlineLocation
      ? 'ci.location AS location'
      : usesLocationJoin
        ? 'l.title AS location'
        : 'NULL AS location';
    const locationJoin = usesLocationJoin && !hasInlineLocation
      ? 'LEFT JOIN Location l ON l.ROWID = ci.location_id'
      : '';

    let sql = `SELECT ci.ROWID AS id, ci.summary AS title, ci.start_date, ci.end_date,
                      ${locationSelect}, ci.description, ci.all_day
               FROM CalendarItem ci ${locationJoin} WHERE 1=1`;

    const sample = db.prepare('SELECT start_date FROM CalendarItem WHERE start_date IS NOT NULL LIMIT 1').get() as
      | { start_date: number }
      | undefined;
    const usesCoreDataEpoch = !!sample && sample.start_date < 1_000_000_000;

    const params: number[] = [];
    if (query.startMs !== undefined) {
      sql += ` AND ci.start_date >= ?`;
      params.push(
        usesCoreDataEpoch
          ? Math.floor((query.startMs - Date.UTC(2001, 0, 1)) / 1000)
          : Math.floor(query.startMs / 1000),
      );
    }
    if (query.endMs !== undefined) {
      sql += ` AND ci.start_date <= ?`;
      params.push(
        usesCoreDataEpoch
          ? Math.floor((query.endMs - Date.UTC(2001, 0, 1)) / 1000)
          : Math.floor(query.endMs / 1000),
      );
    }
    sql += ` ORDER BY ci.start_date ASC LIMIT 500`;

    const rows = db.prepare(sql).all(...params) as {
      id: number;
      title?: string;
      start_date: number;
      end_date?: number;
      location?: string;
      description?: string;
      all_day?: number;
    }[];
    return rows.map((r) => ({
      id: String(r.id),
      title: r.title ?? 'Untitled',
      startMs: calendarDateToMs(r.start_date, usesCoreDataEpoch),
      endMs: r.end_date !== undefined ? calendarDateToMs(r.end_date, usesCoreDataEpoch) : undefined,
      location: r.location ?? undefined,
      notes: r.description ?? undefined,
      allDay: r.all_day === 1,
    }));
  } catch {
    return [];
  } finally {
    db.close();
  }
}

function readLegacyIosNotes(db: ReadonlyDb, search?: string): PhoneNote[] {
  let rows = db
    .prepare(
      `SELECT n.Z_PK AS id, n.ZTITLE AS title, b.ZCONTENT AS body, n.ZMODIFICATIONDATE AS mod
       FROM ZNOTE n
       LEFT JOIN ZNOTEBODY b ON b.ZOWNER = n.Z_PK
       WHERE (n.ZDELETEDFLAG IS NULL OR n.ZDELETEDFLAG = 0)
       ORDER BY n.ZMODIFICATIONDATE DESC LIMIT 500`,
    )
    .all() as { id: number; title?: string; body?: string; mod?: number }[];

  if (search?.trim()) {
    const q = search.trim().toLowerCase();
    rows = rows.filter(
      (r) =>
        (r.title ?? '').toLowerCase().includes(q) || (r.body ?? '').toLowerCase().includes(q),
    );
  }

  return rows.map((r) => ({
    id: String(r.id),
    title: r.title?.trim() || 'Untitled',
    body: r.body ?? undefined,
    modifiedMs: coreDataDateToMs(r.mod),
  }));
}

export function readIosNotes(dbPath: string, search?: string): PhoneNote[] {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (tableExists(db, 'note')) {
      let rows = db
        .prepare('SELECT id, title, body, modification_date FROM note ORDER BY modification_date DESC')
        .all() as { id: number; title?: string; body?: string; modification_date?: number }[];
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            (r.title ?? '').toLowerCase().includes(q) || (r.body ?? '').toLowerCase().includes(q),
        );
      }
      return rows.map((r) => ({
        id: String(r.id),
        title: r.title ?? 'Untitled',
        body: r.body ?? undefined,
        modifiedMs: r.modification_date ? r.modification_date * 1000 : undefined,
      }));
    }
    if (tableExists(db, 'ZNOTE')) return readLegacyIosNotes(db, search);
    if (tableExists(db, 'ZICCLOUDSYNCINGOBJECT')) {
      let rows = db
        .prepare(
          `SELECT Z_PK AS id, ZTITLE1 AS title, ZSNIPPET AS body, ZMODIFICATIONDATE AS mod
           FROM ZICCLOUDSYNCINGOBJECT
           WHERE ZTITLE1 IS NOT NULL OR ZSNIPPET IS NOT NULL
           ORDER BY ZMODIFICATIONDATE DESC LIMIT 500`,
        )
        .all() as { id: number; title?: string; body?: string; mod?: number }[];
      if (search?.trim()) {
        const q = search.trim().toLowerCase();
        rows = rows.filter(
          (r) =>
            (r.title ?? '').toLowerCase().includes(q) || (r.body ?? '').toLowerCase().includes(q),
        );
      }
      return rows.map((r) => ({
        id: String(r.id),
        title: r.title ?? 'Untitled',
        body: r.body ?? undefined,
        modifiedMs: coreDataDateToMs(r.mod),
      }));
    }
    return [];
  } finally {
    db.close();
  }
}

export function readIosMail(dbPath: string, search?: string): PhoneEmail[] {
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    let rows: {
      id: number;
      subject?: string;
      sender?: string;
      date_sent?: number;
      summary?: string;
      preview?: string;
      to_addrs?: string;
    }[] = [];

    const hasAddresses = tableExists(db, 'addresses');

    if (tableExists(db, 'messages')) {
      const hasPreview = tableExists(db, 'subjects');
      if (hasPreview) {
        rows = db
          .prepare(
            `SELECT m.ROWID AS id, s.subject, m.sender, m.date_sent, m.summary, m.preview
             FROM messages m
             LEFT JOIN subjects s ON m.subject = s.ROWID
             ORDER BY m.date_sent DESC LIMIT 500`,
          )
          .all() as typeof rows;
      } else {
        rows = db
          .prepare(
            `SELECT ROWID AS id, subject, sender, date_sent, summary, preview
             FROM messages ORDER BY date_sent DESC LIMIT 500`,
          )
          .all() as typeof rows;
      }
    }

    if (rows.length === 0 && tableExists(db, 'message')) {
      rows = db
        .prepare(
          `SELECT ROWID AS id, subject, sender, date AS date_sent, snippet AS summary
           FROM message ORDER BY date DESC LIMIT 500`,
        )
        .all() as typeof rows;
    }

    if (hasAddresses && rows.length > 0) {
      const toStmt = db.prepare(
        `SELECT GROUP_CONCAT(address, ', ') AS to_addrs
         FROM addresses WHERE message = ? AND (type = 1 OR type = 'to')`,
      );
      for (const row of rows) {
        const toRow = toStmt.get(row.id) as { to_addrs?: string } | undefined;
        row.to_addrs = toRow?.to_addrs ?? undefined;
      }
    }

    if (search?.trim()) {
      const q = search.trim().toLowerCase();
      rows = rows.filter(
        (r) =>
          (r.subject ?? '').toLowerCase().includes(q) ||
          (r.sender ?? '').toLowerCase().includes(q) ||
          (r.summary ?? '').toLowerCase().includes(q) ||
          (r.preview ?? '').toLowerCase().includes(q),
      );
    }
    return rows.map((r) => ({
      id: String(r.id),
      subject: r.subject ?? '(No subject)',
      from: r.sender ?? undefined,
      to: r.to_addrs ?? undefined,
      dateMs: r.date_sent ? iosMessageDateToMs(r.date_sent) : undefined,
      preview: r.preview ?? r.summary ?? undefined,
    }));
  } finally {
    db.close();
  }
}

export function iosAvailableCategories(
  dbPaths: Partial<
    Record<
      'sms' | 'contacts' | 'calendar' | 'notes' | 'mail' | 'call-history' | 'voicemail' | 'browser-history',
      string | null
    >
  >,
  manifestKeys?: Partial<
    Record<
      'sms' | 'contacts' | 'calendar' | 'notes' | 'mail' | 'call-history' | 'voicemail' | 'browser-history',
      boolean
    >
  >,
  indexHasMedia?: { mail?: boolean; music?: boolean; camera?: boolean },
): PhoneCategory[] {
  const cats: PhoneCategory[] = [];
  if (dbPaths.sms || manifestKeys?.sms) cats.push('messages');
  if (dbPaths.contacts || manifestKeys?.contacts) cats.push('contacts');
  if (dbPaths.calendar || manifestKeys?.calendar) cats.push('calendar');
  if (dbPaths.notes || manifestKeys?.notes) cats.push('notes');
  if (dbPaths['call-history'] || manifestKeys?.['call-history']) cats.push('calls');
  if (dbPaths.voicemail || manifestKeys?.voicemail) cats.push('voicemail');
  if (dbPaths['browser-history'] || manifestKeys?.['browser-history']) cats.push('browser-history');
  if (dbPaths.mail || manifestKeys?.mail) cats.push('mail');
  if (indexHasMedia?.music) cats.push('music');
  if (indexHasMedia?.camera) cats.push('camera-roll');
  return cats;
}

export { readIosCallHistory } from '../../../phone/calls/readers';
export { readIosVoicemail } from '../../../phone/voicemail/readers';
