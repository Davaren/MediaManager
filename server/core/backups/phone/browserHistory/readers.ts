import * as crypto from 'crypto';
import type {
  PhoneBrowserHistoryEntry,
  PhoneBrowserSource,
} from '../../../../../src/shared/types';
import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import { tableExists } from '../../handlers/phone/dbUtils';
import { pickSchemaHandler, type PhoneSchemaHandler } from '../../handlers/phone/types';
import type { PhoneDb } from '../../handlers/phone/dbUtils';
import { classifyBrowserHistoryPath } from './classify';
import {
  chromiumVisitTimeToMs,
  firefoxVisitTimeToMs,
  legacyAndroidVisitTimeToMs,
  safariVisitTimeToMs,
} from './timestamps';

const HISTORY_LIMIT = 500;

function dbKey(dbPath: string): string {
  return crypto.createHash('sha1').update(dbPath).digest('hex').slice(0, 8);
}

function makeEntryId(
  source: PhoneBrowserSource,
  dbPath: string,
  rowId: string | number,
): string {
  return `${source}:${dbKey(dbPath)}:${rowId}`;
}

function filterBySearch(
  entries: PhoneBrowserHistoryEntry[],
  search?: string,
): PhoneBrowserHistoryEntry[] {
  if (!search?.trim()) return entries;
  const q = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      e.url.toLowerCase().includes(q) ||
      (e.title ?? '').toLowerCase().includes(q) ||
      e.sourceLabel.toLowerCase().includes(q),
  );
}

function readSafariHistory(db: PhoneDb): PhoneBrowserHistoryEntry[] {
  const rows = db
    .prepare(
      `SELECT hi.id AS item_id, hi.url, hi.visit_count,
              hv.id AS visit_id, hv.visit_time, hv.title
       FROM history_items hi
       JOIN history_visits hv ON hv.history_item = hi.id
       ORDER BY hv.visit_time DESC
       LIMIT ?`,
    )
    .all(HISTORY_LIMIT) as {
    item_id: number;
    url: string;
    visit_count: number;
    visit_id: number;
    visit_time: number;
    title?: string;
  }[];

  return rows.map((r) => ({
    id: makeEntryId('safari', '', r.visit_id),
    url: r.url,
    title: r.title?.trim() || undefined,
    visitedMs: safariVisitTimeToMs(r.visit_time),
    visitCount: r.visit_count,
    source: 'safari' as const,
    sourceLabel: 'Safari',
  }));
}

function readChromiumHistory(db: PhoneDb, source: PhoneBrowserSource, sourceLabel: string): PhoneBrowserHistoryEntry[] {
  const hasUrls = tableExists(db, 'urls');
  const hasVisits = tableExists(db, 'visits');
  if (!hasUrls || !hasVisits) return [];

  const rows = db
    .prepare(
      `SELECT u.id AS url_id, u.url, u.title, u.visit_count,
              v.id AS visit_id, v.visit_time
       FROM urls u
       JOIN visits v ON v.url = u.id
       ORDER BY v.visit_time DESC
       LIMIT ?`,
    )
    .all(HISTORY_LIMIT) as {
    url_id: number;
    url: string;
    title?: string;
    visit_count?: number;
    visit_id: number;
    visit_time: number;
  }[];

  return rows.map((r) => ({
    id: makeEntryId(source, '', r.visit_id),
    url: r.url,
    title: r.title?.trim() || undefined,
    visitedMs: chromiumVisitTimeToMs(r.visit_time),
    visitCount: r.visit_count,
    source,
    sourceLabel,
  }));
}

function readFirefoxHistory(db: PhoneDb): PhoneBrowserHistoryEntry[] {
  if (!tableExists(db, 'moz_places') || !tableExists(db, 'moz_historyvisits')) return [];

  const rows = db
    .prepare(
      `SELECT p.id AS place_id, p.url, p.title, p.visit_count,
              v.id AS visit_id, v.visit_date
       FROM moz_places p
       JOIN moz_historyvisits v ON v.place_id = p.id
       WHERE p.url IS NOT NULL AND p.url != ''
       ORDER BY v.visit_date DESC
       LIMIT ?`,
    )
    .all(HISTORY_LIMIT) as {
    place_id: number;
    url: string;
    title?: string;
    visit_count?: number;
    visit_id: number;
    visit_date: number;
  }[];

  return rows.map((r) => ({
    id: makeEntryId('firefox', '', r.visit_id),
    url: r.url,
    title: r.title?.trim() || undefined,
    visitedMs: firefoxVisitTimeToMs(r.visit_date),
    visitCount: r.visit_count,
    source: 'firefox' as const,
    sourceLabel: 'Firefox',
  }));
}

function readLegacyAndroidHistory(db: PhoneDb): PhoneBrowserHistoryEntry[] {
  if (!tableExists(db, 'history')) return [];

  const rows = db
    .prepare(
      `SELECT _id AS id, url, title, date, visits
       FROM history
       WHERE url IS NOT NULL AND url != ''
       ORDER BY date DESC
       LIMIT ?`,
    )
    .all(HISTORY_LIMIT) as {
    id: number;
    url: string;
    title?: string;
    date: number;
    visits?: number;
  }[];

  return rows.map((r) => ({
    id: makeEntryId('android-browser', '', r.id),
    url: r.url,
    title: r.title?.trim() || undefined,
    visitedMs: legacyAndroidVisitTimeToMs(r.date),
    visitCount: r.visits,
    source: 'android-browser' as const,
    sourceLabel: 'Android Browser',
  }));
}

const historyHandlers: PhoneSchemaHandler<
  { source: PhoneBrowserSource; sourceLabel: string; dbPath: string },
  PhoneBrowserHistoryEntry[]
>[] = [
  {
    id: 'safari',
    canHandle: (db) => tableExists(db, 'history_items') && tableExists(db, 'history_visits'),
    read: (db, args) => {
      const entries = readSafariHistory(db);
      return entries.map((e) => ({
        ...e,
        id: makeEntryId('safari', args.dbPath, e.id.split(':').pop()!),
      }));
    },
  },
  {
    id: 'chromium',
    canHandle: (db) => tableExists(db, 'urls') && tableExists(db, 'visits'),
    read: (db, args) => {
      const entries = readChromiumHistory(db, args.source, args.sourceLabel);
      return entries.map((e) => ({
        ...e,
        id: makeEntryId(args.source, args.dbPath, e.id.split(':').pop()!),
      }));
    },
  },
  {
    id: 'firefox',
    canHandle: (db) => tableExists(db, 'moz_places') && tableExists(db, 'moz_historyvisits'),
    read: (db, args) => {
      const entries = readFirefoxHistory(db);
      return entries.map((e) => ({
        ...e,
        id: makeEntryId('firefox', args.dbPath, e.id.split(':').pop()!),
      }));
    },
  },
  {
    id: 'legacy-android',
    canHandle: (db) => tableExists(db, 'history'),
    read: (db, args) => {
      const entries = readLegacyAndroidHistory(db);
      return entries.map((e) => ({
        ...e,
        id: makeEntryId('android-browser', args.dbPath, e.id.split(':').pop()!),
      }));
    },
  },
];

export function readBrowserHistoryFromDb(
  dbPath: string,
  relativePath: string,
  search?: string,
): PhoneBrowserHistoryEntry[] {
  let db: PhoneDb;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }

  try {
    const { source, sourceLabel } = classifyBrowserHistoryPath(relativePath);
    const handler = pickSchemaHandler(historyHandlers, db);
    if (!handler) return [];
    const entries = handler.read(db, { source, sourceLabel, dbPath });
    return filterBySearch(entries, search);
  } finally {
    db.close();
  }
}

export function mergeBrowserHistoryEntries(
  batches: PhoneBrowserHistoryEntry[],
  search?: string,
  maxEntries = 1000,
): PhoneBrowserHistoryEntry[] {
  const merged = [...batches].sort((a, b) => b.visitedMs - a.visitedMs);
  const filtered = filterBySearch(merged, search);
  return filtered.slice(0, maxEntries);
}
