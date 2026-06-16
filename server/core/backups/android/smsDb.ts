import * as path from 'path';
import type { BackupMediaSource } from '../../../../src/shared/types';
import { openReadonlyDatabase } from '../../sqlite/readonlyDb';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';

export interface AndroidMmsAttachmentMeta {
  relativePath: string;
  dateMs?: number;
  handle?: string;
  isFromMe?: boolean;
  messageId?: number;
  chatId?: number;
}

function normalizeMmsPath(dataPath: string): string {
  let p = dataPath.replace(/\\/g, '/');
  if (p.startsWith('file://')) p = p.slice(7);
  const idx = p.indexOf('com.android.providers.telephony');
  if (idx >= 0) return p.substring(idx);
  return p.replace(/^\/+/, '');
}

export function loadAndroidMmsAttachmentMeta(mmssmsDbPath: string): Map<string, AndroidMmsAttachmentMeta> {
  const result = new Map<string, AndroidMmsAttachmentMeta>();
  let db: ReadonlyDb;
  try {
    db = openReadonlyDatabase(mmssmsDbPath);
  } catch {
    return result;
  }

  try {
    const tables = db
      .prepare("SELECT name FROM sqlite_master WHERE type='table'")
      .all() as { name: string }[];
    const tableNames = new Set(tables.map((t) => t.name));
    if (!tableNames.has('part') || !tableNames.has('pdu')) return result;

    const hasAddr = tableNames.has('addr');
    const rows = db
      .prepare(
        `SELECT p._id AS message_id, p.thread_id AS chat_id, p.date, p.msg_box,
                pt._data AS data_path, pt.ct AS mime_type
         FROM pdu p
         JOIN part pt ON pt.mid = p._id
         WHERE pt.ct LIKE 'image/%' OR pt.ct LIKE 'video/%'
            OR pt._data GLOB '*.jpg' OR pt._data GLOB '*.jpeg' OR pt._data GLOB '*.png'
            OR pt._data GLOB '*.gif' OR pt._data GLOB '*.heic' OR pt._data GLOB '*.mp4'
            OR pt._data GLOB '*.mov' OR pt._data GLOB '*.3gp'`,
      )
      .all() as {
      message_id: number;
      chat_id: number;
      date: number;
      msg_box: number;
      data_path?: string;
      mime_type?: string;
    }[];

    const handleCache = new Map<number, string>();
    if (hasAddr) {
      const addrRows = db
        .prepare('SELECT msg_id, address FROM addr WHERE type IN (137, 151)')
        .all() as { msg_id: number; address: string }[];
      for (const row of addrRows) {
        if (!handleCache.has(row.msg_id)) handleCache.set(row.msg_id, row.address);
      }
    }

    for (const row of rows) {
      if (!row.data_path) continue;
      const relativePath = normalizeMmsPath(row.data_path);
      const dateMs = row.date > 1e12 ? row.date : row.date * 1000;
      result.set(relativePath, {
        relativePath,
        dateMs,
        handle: handleCache.get(row.message_id),
        isFromMe: row.msg_box === 1,
        messageId: row.message_id,
        chatId: row.chat_id,
      });
      // Also index by basename for fuzzy matching against extracted paths
      const base = path.basename(relativePath);
      if (base && !result.has(base)) {
        result.set(base, {
          relativePath,
          dateMs,
          handle: handleCache.get(row.message_id),
          isFromMe: row.msg_box === 1,
          messageId: row.message_id,
          chatId: row.chat_id,
        });
      }
    }
  } finally {
    db.close();
  }

  return result;
}

export function lookupAndroidMmsMeta(
  metaMap: Map<string, AndroidMmsAttachmentMeta>,
  relativePath: string,
): AndroidMmsAttachmentMeta | undefined {
  const normalized = relativePath.replace(/\\/g, '/');
  const direct = metaMap.get(normalized);
  if (direct) return direct;
  const base = path.basename(normalized);
  return metaMap.get(base) ?? metaMap.get(normalized.toLowerCase());
}

export function enrichAndroidMessageName(
  relativePath: string,
  meta: AndroidMmsAttachmentMeta | undefined,
  source: BackupMediaSource,
): { name: string; mtimeMs?: number } {
  if (source !== 'messages' || !meta) {
    return { name: path.basename(relativePath) };
  }
  const base = path.basename(relativePath);
  const prefix = meta.handle ? `Messages-${meta.handle}-` : 'Messages-';
  return {
    name: `${prefix}${base}`,
    mtimeMs: meta.dateMs,
  };
}
