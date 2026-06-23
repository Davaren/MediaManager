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
import { readPlistFile } from '../../ios/plistUtil';import {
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

function webHistoryDateEntries(raw: unknown): unknown[] {
  if (Array.isArray(raw)) return raw;
  if (raw && typeof raw === 'object') return Object.values(raw as Record<string, unknown>);
  return [];
}

function legacySafariVisitTimeToMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'number' && Number.isFinite(raw)) return safariVisitTimeToMs(raw);
  return 0;
}

function extractSafariHistoryUrl(dict: Record<string, unknown>): string {
  const direct = dict[''] ?? dict.url ?? dict.URL ?? dict.PageURL ?? dict.pageURL;
  if (typeof direct === 'string' && direct.trim()) return direct.trim();
  return '';
}

function parseSafariHistoryEntry(
  entry: unknown,
  plistPath: string,
  idSuffix: string | number,
  fallbackVisitedMs = 0,
): PhoneBrowserHistoryEntry | null {
  if (!entry || typeof entry !== 'object') return null;
  const dict = entry as Record<string, unknown>;

  const nestedPages = dict.History ?? dict.history ?? dict.pageHistory ?? dict.PageHistory;
  if (Array.isArray(nestedPages)) {
    return null;
  }

  const url = extractSafariHistoryUrl(dict);
  if (!url) return null;

  const title = String(
    dict.title ?? dict.displayTitle ?? dict.PageTitle ?? dict.pageTitle ?? dict.Title ?? '',
  ).trim();
  const visitedMs =
    legacySafariVisitTimeToMs(dict.lastVisitedDate ?? dict.LastVisitedDate ?? dict.visitDate) ||
    fallbackVisitedMs;
  const visitCountRaw = dict.visitCount ?? dict.VisitCount;
  const visitCount =
    typeof visitCountRaw === 'number' && Number.isFinite(visitCountRaw)
      ? visitCountRaw
      : undefined;

  return {
    id: makeEntryId('safari', plistPath, idSuffix),
    url,
    title: title || undefined,
    visitedMs,
    visitCount,
    source: 'safari',
    sourceLabel: 'Safari',
  };
}

function readLegacySafariHistoryPlist(
  plistPath: string,
  search?: string,
): PhoneBrowserHistoryEntry[] {
  let root: Record<string, unknown>;
  try {
    root = readPlistFile(plistPath) as Record<string, unknown>;
  } catch {
    return [];
  }

  const entries: PhoneBrowserHistoryEntry[] = [];
  const dates = webHistoryDateEntries(root.WebHistoryDates);

  for (let dateIdx = 0; dateIdx < dates.length; dateIdx++) {
    const dateEntry = dates[dateIdx];
    if (!dateEntry || typeof dateEntry !== 'object') continue;
    const dict = dateEntry as Record<string, unknown>;

    const nestedPages = dict.History ?? dict.history ?? dict.pageHistory ?? dict.PageHistory;
    const containerVisitedMs = legacySafariVisitTimeToMs(
      dict.visitDate ?? dict.VisitDate ?? dict.lastVisitedDate,
    );

    if (Array.isArray(nestedPages)) {
      for (let pageIdx = 0; pageIdx < nestedPages.length; pageIdx++) {
        const page = nestedPages[pageIdx];
        const parsed = parseSafariHistoryEntry(
          page,
          plistPath,
          `${dateIdx}:${pageIdx}`,
          containerVisitedMs,
        );
        if (parsed) entries.push(parsed);
      }
      continue;
    }

    const parsed = parseSafariHistoryEntry(dateEntry, plistPath, dateIdx, containerVisitedMs);
    if (parsed) entries.push(parsed);
  }

  return filterBySearch(entries, search).slice(0, HISTORY_LIMIT);
}

export function readBrowserHistoryFromDb(
  dbPath: string,
  relativePath: string,
  search?: string,
): PhoneBrowserHistoryEntry[] {
  const lowerPath = relativePath.toLowerCase();
  if (lowerPath.endsWith('history.plist') || dbPath.toLowerCase().endsWith('.plist')) {
    return readLegacySafariHistoryPlist(dbPath, search);
  }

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
