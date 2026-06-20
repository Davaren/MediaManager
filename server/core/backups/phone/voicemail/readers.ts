import * as crypto from 'crypto';
import * as fs from 'fs';
import * as path from 'path';
import type { PhoneVoicemailEntry } from '../../../../../src/shared/types';
import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import { tableExists, columnExists } from '../../handlers/phone/dbUtils';

const VOICEMAIL_LIMIT = 500;
const IOS_APPLE_EPOCH = 978307200;

export type VoicemailAudioChecker = (relativePath: string) => boolean;

function makeVoicemailId(platform: 'ios' | 'android', dbPath: string, rowId: string | number): string {
  const key = crypto.createHash('sha1').update(`${platform}:${dbPath}:${rowId}`).digest('hex').slice(0, 12);
  return `${platform}:vm:${key}:${rowId}`;
}

function iosDateToMs(raw: number | null | undefined): number {
  if (raw == null || !Number.isFinite(raw)) return 0;
  return Math.round((raw + IOS_APPLE_EPOCH) * 1000);
}

function decodeIosText(raw: unknown): string | undefined {
  if (raw == null) return undefined;
  if (typeof raw === 'string') {
    const trimmed = raw.replace(/\0/g, '').trim();
    return trimmed || undefined;
  }
  if (Buffer.isBuffer(raw) || raw instanceof Uint8Array) {
    const buf = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
    const text = buf.toString('utf8').replace(/\0/g, '').trim();
    return text || undefined;
  }
  const s = String(raw).trim();
  return s || undefined;
}

function readTranscriptFile(backupRoot: string | undefined, audioFileName: string): string | undefined {
  if (!backupRoot || !audioFileName) return undefined;
  const base = path.basename(audioFileName, path.extname(audioFileName));
  const transcriptPath = path.join(backupRoot, 'Library', 'Voicemail', `${base}.transcript`);
  try {
    if (fs.existsSync(transcriptPath)) {
      return fs.readFileSync(transcriptPath, 'utf8').trim() || undefined;
    }
  } catch {
    // ignore
  }
  return undefined;
}

function filterVoicemail(entries: PhoneVoicemailEntry[], search?: string): PhoneVoicemailEntry[] {
  if (!search?.trim()) return entries;
  const q = search.trim().toLowerCase();
  return entries.filter(
    (e) =>
      (e.sender ?? '').toLowerCase().includes(q) ||
      (e.contactName ?? '').toLowerCase().includes(q) ||
      (e.transcript ?? '').toLowerCase().includes(q),
  );
}

function findIosVoicemailTable(db: ReturnType<typeof openReadonlyDatabase>): string | null {
  const candidates = ['ZVOICEMAILMESSAGE', 'ZVMMESSAGE', 'ZVOICEMAILITEM'];
  for (const name of candidates) {
    if (tableExists(db, name)) return name;
  }
  const row = db
    .prepare(
      "SELECT name FROM sqlite_master WHERE type='table' AND name LIKE 'Z%VOICE%' LIMIT 1",
    )
    .get() as { name?: string } | undefined;
  return row?.name ?? null;
}

export function readIosVoicemail(
  dbPath: string,
  search?: string,
  options?: { checkAudio?: VoicemailAudioChecker; backupRoot?: string },
): PhoneVoicemailEntry[] {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    const table = findIosVoicemailTable(db);
    if (!table) return [];

    const dateCol = ['ZDATE', 'ZCREATIONDATE', 'ZTIMESTAMP'].find((c) => columnExists(db, table, c)) ?? 'ZDATE';
    const senderCol = ['ZSENDER', 'ZFROM', 'ZADDRESS', 'ZCALLERID'].find((c) =>
      columnExists(db, table, c),
    );
    const durationCol = ['ZDURATION', 'ZLENGTH'].find((c) => columnExists(db, table, c));
    const pathCol = ['ZPATH', 'ZFILEPATH', 'ZAUDIOFILE', 'ZRECORDINGPATH'].find((c) =>
      columnExists(db, table, c),
    );
    const flagsCol = columnExists(db, table, 'ZFLAGS') ? 'ZFLAGS' : null;
    const textCol = ['ZTEXT', 'ZTRANSCRIPTION', 'ZTRANSCRIPT'].find((c) => columnExists(db, table, c));

    const cols = ['Z_PK', dateCol];
    if (senderCol) cols.push(senderCol);
    if (durationCol) cols.push(durationCol);
    if (pathCol) cols.push(pathCol);
    if (flagsCol) cols.push(flagsCol);
    if (textCol) cols.push(textCol);

    const rows = db
      .prepare(`SELECT ${cols.join(', ')} FROM ${table} ORDER BY ${dateCol} DESC LIMIT ?`)
      .all(VOICEMAIL_LIMIT) as Record<string, unknown>[];

    const entries: PhoneVoicemailEntry[] = rows.map((r) => {
      const pk = r.Z_PK as number;
      const audioFile = pathCol ? decodeIosText(r[pathCol]) : undefined;
      let audioRelativePath: string | undefined;
      if (audioFile) {
        audioRelativePath = audioFile.startsWith('Library/')
          ? audioFile
          : `Library/Voicemail/${path.basename(audioFile)}`;
      }
      const audioAvailable = audioRelativePath
        ? (options?.checkAudio?.(audioRelativePath) ?? false)
        : false;
      const transcriptFromDb = textCol ? decodeIosText(r[textCol]) : undefined;
      const transcript =
        transcriptFromDb ??
        (audioFile ? readTranscriptFile(options?.backupRoot, audioFile) : undefined);

      return {
        id: makeVoicemailId('ios', dbPath, pk),
        dateMs: iosDateToMs(r[dateCol] as number),
        sender: senderCol ? decodeIosText(r[senderCol]) : undefined,
        durationSec:
          durationCol && typeof r[durationCol] === 'number' && (r[durationCol] as number) > 0
            ? Math.round(r[durationCol] as number)
            : undefined,
        transcript,
        audioAvailable,
        audioRelativePath,
        flags: flagsCol ? decodeIosText(r[flagsCol]) : undefined,
      };
    });

    return filterVoicemail(entries, search);
  } finally {
    db.close();
  }
}

export function readAndroidVoicemail(
  dbPath: string,
  search?: string,
  _options?: { checkAudio?: VoicemailAudioChecker },
): PhoneVoicemailEntry[] {
  let db;
  try {
    db = openReadonlyDatabase(dbPath);
  } catch {
    return [];
  }
  try {
    if (!tableExists(db, 'calls')) return [];

    const hasCachedName = columnExists(db, 'calls', 'cached_name');
    const cols = ['_id', 'number', 'date', 'duration', ...(hasCachedName ? ['cached_name'] : [])];

    const rows = db
      .prepare(`SELECT ${cols.join(', ')} FROM calls WHERE type = 4 ORDER BY date DESC LIMIT ?`)
      .all(VOICEMAIL_LIMIT) as Record<string, unknown>[];

    const entries: PhoneVoicemailEntry[] = rows.map((r) => {
      const id = r._id as number;
      return {
        id: makeVoicemailId('android', dbPath, id),
        dateMs: typeof r.date === 'number' ? r.date : 0,
        sender: typeof r.number === 'string' ? r.number : undefined,
        contactName: hasCachedName ? (r.cached_name as string | undefined) : undefined,
        durationSec:
          typeof r.duration === 'number' && r.duration > 0 ? Math.round(r.duration) : undefined,
        audioAvailable: false,
      };
    });

    return filterVoicemail(entries, search);
  } finally {
    db.close();
  }
}

export function readVoicemailFromDb(
  dbPath: string,
  platform: 'ios' | 'android',
  search?: string,
  options?: { checkAudio?: VoicemailAudioChecker; backupRoot?: string },
): PhoneVoicemailEntry[] {
  return platform === 'ios'
    ? readIosVoicemail(dbPath, search, options)
    : readAndroidVoicemail(dbPath, search, options);
}
