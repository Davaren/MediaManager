import * as crypto from 'crypto';
import type { PhoneCallEntry } from '../../../../../src/shared/types';
import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import { tableExists, columnExists } from '../../handlers/phone/dbUtils';

const CALL_LIMIT = 500;
const IOS_APPLE_EPOCH = 978307200;

function makeCallId(platform: 'ios' | 'android', dbPath: string, rowId: string | number): string {
  const key = crypto.createHash('sha1').update(`${platform}:${dbPath}:${rowId}`).digest('hex').slice(0, 12);
  return `${platform}:${key}:${rowId}`;
}

function iosDateToMs(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(raw)) return 0;
  return Math.round((raw + IOS_APPLE_EPOCH) * 1000);
}

function decodeIosAddress(raw: unknown): string | undefined {
  if (raw == null) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.replace(/\0/g, '').trim();
    return trimmed || undefined;
  }
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    if (buf.length === 0) return undefined;
    const text = buf.toString('utf8').replace(/\0/g, '').trim();
    if (text && /[\d+()]/.test(text)) return text;
    if (buf.length > 6) {
      const prefixed = buf.subarray(4).toString('utf8').replace(/\0/g, '').trim();
      if (prefixed) return prefixed;
    }
    return text || undefined;
  }
  const s = String(raw).trim();
  return s || undefined;
}

function mapIosDirection(
  originated: number | null | undefined,
  answered: number | null | undefined,
): PhoneCallEntry['direction'] {
  if (originated === 1) return 'outgoing';
  if (answered === 0 || answered === null) return 'missed';
  if (originated === 0) return 'incoming';
  return 'unknown';
}

function mapAndroidDirection(type: number | null | undefined): PhoneCallEntry['direction'] {
  switch (type) {
    case 1:
      return 'incoming';
    case 2:
      return 'outgoing';
    case 3:
      return 'missed';
    default:
      return 'unknown';
  }
}

function filterCalls(entries: PhoneCallEntry[], search?: string): PhoneCallEntry[] {
  if (!search?.trim()) return entries;
  const q = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (e.number ?? '').toLowerCase().includes(q) ||
      (e.contactName ?? '').toLowerCase().includes(q) ||
      (e.location ?? '').toLowerCase().includes(q),
  );
}

export function readIosCallHistory(dbPath: string, search?: string): PhoneCallEntry[] {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (tableExists(db, 'ZCALLRECORD')) {
      return readIosModernCallHistory(db, dbPath, search);
    }
    if (tableExists(db, 'call')) {
      return readIosLegacyCallHistory(db, dbPath, search);
    }
    return [];
  } finally {
    db.close();
  }
}

function readIosModernCallHistory(
  db: ReturnType<typeof openReadonlyDatabase>,
  dbPath: string,
  search?: string,
): PhoneCallEntry[] {
  const hasName = columnExists(db, 'ZCALLRECORD', 'ZNAME');
  const hasLocation = columnExists(db, 'ZCALLRECORD', 'ZLOCATION');
  const hasAddress = columnExists(db, 'ZCALLRECORD', 'ZADDRESS');

  const cols = [
    'Z_PK',
    'ZDATE',
    'ZDURATION',
    'ZANSWERED',
    'ZORIGINATED',
    ...(hasAddress ? ['ZADDRESS'] : []),
    ...(hasName ? ['ZNAME'] : []),
    ...(hasLocation ? ['ZLOCATION'] : []),
  ];

  const rows = db
    .prepare(
      `SELECT ${cols.join(', ')} FROM ZCALLRECORD ORDER BY ZDATE DESC LIMIT ?`,
    )
    .all(CALL_LIMIT) as Record<string, unknown>[];

  const entries: PhoneCallEntry[] = rows.map((r) => {
    const pk = r.Z_PK as number;
    const number = hasAddress ? decodeIosAddress(r.ZADDRESS) : undefined;
    const contactName = hasName ? decodeIosAddress(r.ZNAME) : undefined;
    const location = hasLocation ? decodeIosAddress(r.ZLOCATION) : undefined;
    const durationRaw = r.ZDURATION as number | null | undefined;
    return {
      id: makeCallId('ios', dbPath, pk),
      dateMs: iosDateToMs(r.ZDATE as number),
      number,
      contactName,
      direction: mapIosDirection(
        r.ZORIGINATED as number | null | undefined,
        r.ZANSWERED as number | null | undefined,
      ),
      durationSec: durationRaw != null && durationRaw > 0 ? Math.round(durationRaw) : undefined,
      answered: r.ZANSWERED === 1,
      location,
    };
  });

  return filterCalls(entries, search);
}

function readIosLegacyCallHistory(
  db: ReturnType<typeof openReadonlyDatabase>,
  dbPath: string,
  search?: string,
): PhoneCallEntry[] {
  const hasNumber = columnExists(db, 'call', 'number');
  const hasAddress = columnExists(db, 'call', 'address');
  const hasFlags = columnExists(db, 'call', 'flags');
  const hasDuration = columnExists(db, 'call', 'duration');
  const hasDate = columnExists(db, 'call', 'date');

  const cols = [
    'ROWID',
    ...(hasDate ? ['date'] : []),
    ...(hasDuration ? ['duration'] : []),
    ...(hasNumber ? ['number'] : []),
    ...(hasAddress ? ['address'] : []),
    ...(hasFlags ? ['flags'] : []),
  ];

  const rows = db
    .prepare(`SELECT ${cols.join(', ')} FROM call ORDER BY date DESC LIMIT ?`)
    .all(CALL_LIMIT) as Record<string, unknown>[];

  const entries: PhoneCallEntry[] = rows.map((r) => {
    const rowId = r.ROWID as number;
    const number = hasNumber
      ? decodeIosAddress(r.number)
      : hasAddress
        ? decodeIosAddress(r.address)
        : undefined;
    const flags = hasFlags ? (r.flags as number | null | undefined) : undefined;
    const durationRaw = hasDuration ? (r.duration as number | null | undefined) : undefined;
    const dateRaw = hasDate ? (r.date as number | null | undefined) : undefined;
    const direction =
      flags === 4 ? 'outgoing' : flags === 5 ? 'missed' : flags === 1 ? 'incoming' : 'unknown';
    return {
      id: makeCallId('ios', dbPath, rowId),
      dateMs: dateRaw != null && Number.isFinite(dateRaw) ? Math.round(dateRaw * 1000) : 0,
      number,
      direction,
      durationSec: durationRaw != null && durationRaw > 0 ? Math.round(durationRaw) : undefined,
      answered: direction !== 'missed',
    };
  });

  return filterCalls(entries, search);
}

export function readAndroidCallHistory(dbPath: string, search?: string): PhoneCallEntry[] {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (!tableExists(db, 'calls')) return [];

    const hasCachedName = columnExists(db, 'calls', 'cached_name');
    const hasGeocoded = columnExists(db, 'calls', 'geocoded_location');

    const cols = [
      '_id',
      'number',
      'date',
      'duration',
      'type',
      ...(hasCachedName ? ['cached_name'] : []),
      ...(hasGeocoded ? ['geocoded_location'] : []),
    ];

    const rows = db
      .prepare(
        `SELECT ${cols.join(', ')} FROM calls WHERE type != 4 ORDER BY date DESC LIMIT ?`,
      )
      .all(CALL_LIMIT) as Record<string, unknown>[];

    const entries: PhoneCallEntry[] = rows.map((r) => {
      const id = r._id as number;
      return {
        id: makeCallId('android', dbPath, id),
        dateMs: typeof r.date === 'number' ? r.date : 0,
        number: typeof r.number === 'string' ? r.number : undefined,
        contactName: hasCachedName ? (r.cached_name as string | undefined) : undefined,
        direction: mapAndroidDirection(r.type as number),
        durationSec:
          typeof r.duration === 'number' && r.duration > 0 ? Math.round(r.duration) : undefined,
        location: hasGeocoded ? (r.geocoded_location as string | undefined) : undefined,
      };
    });

    return filterCalls(entries, search);
  } finally {
    db.close();
  }
}

export function readCallHistoryFromDb(
  dbPath: string,
  platform: 'ios' | 'android',
  search?: string,
): PhoneCallEntry[] {
  return platform === 'ios'
    ? readIosCallHistory(dbPath, search)
    : readAndroidCallHistory(dbPath, search);
}
