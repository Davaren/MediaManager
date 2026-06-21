import * as crypto from 'crypto';
import * as fs from 'fs';
import type { ManifestMediaEntry } from './mediaQuery';
import { yieldEventLoop } from '../../asyncUtils';
import {
  classifyBackupMediaSource,
  isBackupCameraDomainPath,
  isBackupMediaPath,
  isBackupMusicDomainPath,
} from '../mediaPaths';

function readBytes(data: Buffer, offset: number): [Buffer, number] {
  if (offset + 2 > data.length) return [Buffer.alloc(0), data.length];
  const len = data.readUInt16BE(offset);
  offset += 2;
  if (len === 0xffff) return [Buffer.alloc(0), offset];
  return [data.subarray(offset, offset + len), offset + len];
}

function readString(data: Buffer, offset: number): [string, number] {
  const [bytes, next] = readBytes(data, offset);
  return [bytes.toString('utf8'), next];
}

function readInt(data: Buffer, offset: number, size: number): [number, number] {
  let value = 0;
  for (let i = 0; i < size; i++) {
    value = (value << 8) + data[offset + i];
  }
  return [value, offset + size];
}

export interface MbdbRecord {
  domain: string;
  relativePath: string;
  fileID: string;
  size: number;
  mtimeMs: number;
  protectionClass?: number;
  wrappedKey?: Buffer;
}

function mbdbFileId(domain: string, relativePath: string): string {
  return crypto.createHash('sha1').update(`${domain}-${relativePath}`).digest('hex');
}

export { mbdbFileId };

const mbdbRecordCache = new Map<string, MbdbRecord[]>();
const MBDB_PARSE_YIELD_EVERY = 500;

export function getMbdbRecords(mbdbPath: string): MbdbRecord[] {
  let cached = mbdbRecordCache.get(mbdbPath);
  if (!cached) {
    cached = parseMbdbFile(mbdbPath);
    mbdbRecordCache.set(mbdbPath, cached);
  }
  return cached;
}

export function parseMbdbFile(mbdbPath: string): MbdbRecord[] {
  const data = fs.readFileSync(mbdbPath);
  if (data.subarray(0, 4).toString('ascii') !== 'mbdb') {
    throw new Error('Invalid Manifest.mbdb file.');
  }

  let offset = 6; // skip "mbdb" + 2 unknown bytes
  const records: MbdbRecord[] = [];

  while (offset < data.length) {
    const [domain, o1] = readString(data, offset);
    offset = o1;
    const [relativePath, o2] = readString(data, offset);
    offset = o2;
    const [, o3] = readString(data, offset);
    offset = o3;
    const [, o4] = readString(data, offset);
    offset = o4;
    const [unknown1, o5] = readBytes(data, offset);
    offset = o5;
    const [, o6] = readInt(data, offset, 2);
    offset = o6;
    const [, o7] = readInt(data, offset, 4);
    offset = o7;
    const [, o8] = readInt(data, offset, 4);
    offset = o8;
    const [, o9] = readInt(data, offset, 4);
    offset = o9;
    const [, o10] = readInt(data, offset, 4);
    offset = o10;
    const [mtime, o11] = readInt(data, offset, 4);
    offset = o11;
    const [, o12] = readInt(data, offset, 4);
    offset = o12;
    const [, o13] = readInt(data, offset, 4);
    offset = o13;
    const [size, o14] = readInt(data, offset, 8);
    offset = o14;
    const [, o15] = readInt(data, offset, 1);
    offset = o15;
    const [numProps, o16] = readInt(data, offset, 1);
    offset = o16;
    let protectionClass: number | undefined;
    for (let i = 0; i < numProps; i++) {
      const [propName, p1] = readString(data, offset);
      offset = p1;
      const [propValue, p2] = readString(data, offset);
      offset = p2;
      if (
        propName === 'ProtectionClass' ||
        propName.includes('fileProtectionClass')
      ) {
        const n = parseInt(propValue, 10);
        if (!Number.isNaN(n)) protectionClass = n;
      }
    }

    if (!domain || !relativePath || size <= 0) continue;

    let wrappedKey: Buffer | undefined;
    if (unknown1.length > 4) {
      if (protectionClass === undefined) {
        protectionClass = unknown1.readUInt32BE(0);
      }
      wrappedKey = Buffer.from(unknown1.subarray(4));
    }

    records.push({
      domain,
      relativePath: relativePath.replace(/\\/g, '/'),
      fileID: mbdbFileId(domain, relativePath),
      size,
      mtimeMs: mtime > 0 ? mtime * 1000 : Date.now(),
      protectionClass,
      wrappedKey,
    });
  }

  return records;
}

export async function parseMbdbFileAsync(mbdbPath: string): Promise<MbdbRecord[]> {
  const cached = mbdbRecordCache.get(mbdbPath);
  if (cached) return cached;

  const data = await fs.promises.readFile(mbdbPath);
  if (data.subarray(0, 4).toString('ascii') !== 'mbdb') {
    throw new Error('Invalid Manifest.mbdb file.');
  }

  let offset = 6;
  const records: MbdbRecord[] = [];

  while (offset < data.length) {
    const [domain, o1] = readString(data, offset);
    offset = o1;
    const [relativePath, o2] = readString(data, offset);
    offset = o2;
    const [, o3] = readString(data, offset);
    offset = o3;
    const [, o4] = readString(data, offset);
    offset = o4;
    const [unknown1, o5] = readBytes(data, offset);
    offset = o5;
    const [, o6] = readInt(data, offset, 2);
    offset = o6;
    const [, o7] = readInt(data, offset, 4);
    offset = o7;
    const [, o8] = readInt(data, offset, 4);
    offset = o8;
    const [, o9] = readInt(data, offset, 4);
    offset = o9;
    const [, o10] = readInt(data, offset, 4);
    offset = o10;
    const [mtime, o11] = readInt(data, offset, 4);
    offset = o11;
    const [, o12] = readInt(data, offset, 4);
    offset = o12;
    const [, o13] = readInt(data, offset, 4);
    offset = o13;
    const [size, o14] = readInt(data, offset, 8);
    offset = o14;
    const [, o15] = readInt(data, offset, 1);
    offset = o15;
    const [numProps, o16] = readInt(data, offset, 1);
    offset = o16;
    let protectionClass: number | undefined;
    for (let i = 0; i < numProps; i++) {
      const [propName, p1] = readString(data, offset);
      offset = p1;
      const [propValue, p2] = readString(data, offset);
      offset = p2;
      if (
        propName === 'ProtectionClass' ||
        propName.includes('fileProtectionClass')
      ) {
        const n = parseInt(propValue, 10);
        if (!Number.isNaN(n)) protectionClass = n;
      }
    }

    if (!domain || !relativePath || size <= 0) continue;

    let wrappedKey: Buffer | undefined;
    if (unknown1.length > 4) {
      if (protectionClass === undefined) {
        protectionClass = unknown1.readUInt32BE(0);
      }
      wrappedKey = Buffer.from(unknown1.subarray(4));
    }

    records.push({
      domain,
      relativePath: relativePath.replace(/\\/g, '/'),
      fileID: mbdbFileId(domain, relativePath),
      size,
      mtimeMs: mtime > 0 ? mtime * 1000 : Date.now(),
      protectionClass,
      wrappedKey,
    });

    if (records.length % MBDB_PARSE_YIELD_EVERY === 0) {
      await yieldEventLoop();
    }
  }

  mbdbRecordCache.set(mbdbPath, records);
  return records;
}

export function findMbdbFile(
  mbdbPath: string,
  relativePath: string,
  domain = 'HomeDomain',
): MbdbRecord | null {
  const normalized = relativePath.replace(/\\/g, '/');
  return (
    getMbdbRecords(mbdbPath).find(
      (r) => r.domain === domain && r.relativePath === normalized,
    ) ?? null
  );
}

export function findMbdbMailFile(mbdbPath: string): MbdbRecord | null {
  return (
    getMbdbRecords(mbdbPath).find(
      (r) =>
        r.relativePath.includes('Envelope Index') || r.relativePath.endsWith('EnvelopeIndex'),
    ) ?? null
  );
}

export function findMbdbFileLike(
  mbdbPath: string,
  pathPattern: string,
  domain = 'HomeDomain',
): MbdbRecord | null {
  return matchMbdbPathLike(getMbdbRecords(mbdbPath), pathPattern, domain);
}

const ATTACHMENT_GUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

/** Match an SMS attachment record when sms.db path differs slightly from manifest path. */
export function matchMbdbAttachmentRecord(
  records: MbdbRecord[],
  storagePath: string,
): MbdbRecord | null {
  const normalized = storagePath.replace(/\\/g, '/');
  for (const domain of ['HomeDomain', 'MediaDomain'] as const) {
    const normalizedPath = normalized;
    const exact = records.find(
      (r) => r.domain === domain && r.relativePath.replace(/\\/g, '/') === normalizedPath,
    );
    if (exact) return exact;
  }

  const attachmentRecords = records.filter((r) =>
    r.relativePath.replace(/\\/g, '/').includes('Library/SMS/Attachments/'),
  );
  if (attachmentRecords.length === 0) return null;

  const guidMatch = normalized.match(ATTACHMENT_GUID_RE);
  if (guidMatch) {
    const guid = guidMatch[0].toUpperCase();
    const hits = attachmentRecords.filter((r) =>
      r.relativePath.replace(/\\/g, '/').toUpperCase().includes(guid),
    );
    if (hits.length > 0) {
      hits.sort((a, b) => a.relativePath.length - b.relativePath.length);
      return hits[0];
    }
  }

  const basename = normalized.split('/').pop()?.toLowerCase();
  if (basename) {
    const hits = attachmentRecords.filter((r) =>
      r.relativePath.replace(/\\/g, '/').toLowerCase().endsWith(`/${basename}`),
    );
    if (hits.length > 0) {
      hits.sort((a, b) => a.relativePath.length - b.relativePath.length);
      return hits[0];
    }
  }

  return null;
}

/** Resolve an SMS attachment blob in MBDB when sms.db path differs slightly from manifest path. */
export function findMbdbAttachmentFile(
  mbdbPath: string,
  storagePath: string,
): MbdbRecord | null {
  return matchMbdbAttachmentRecord(getMbdbRecords(mbdbPath), storagePath);
}

export function matchMbdbPathLike(
  records: MbdbRecord[],
  pathPattern: string,
  domain = 'HomeDomain',
): MbdbRecord | null {
  const needle = pathPattern.replace(/%/g, '').replace(/\\/g, '/').toLowerCase();
  const matches = records.filter((r) => {
    if (r.domain !== domain) return false;
    return r.relativePath.replace(/\\/g, '/').toLowerCase().includes(needle);
  });
  if (matches.length === 0) return null;
  matches.sort((a, b) => a.relativePath.length - b.relativePath.length);
  return matches[0];
}

export function queryMbdbBrowserHistoryRefs(mbdbPath: string): MbdbRecord[] {
  const seen = new Set<string>();
  const refs: MbdbRecord[] = [];

  for (const r of getMbdbRecords(mbdbPath)) {
    const normalized = r.relativePath.replace(/\\/g, '/');
    const lower = normalized.toLowerCase();
    if (lower.includes('favicon') || lower.includes('web data') || lower.includes('cookies')) {
      continue;
    }
    const isHistoryDb =
      lower.endsWith('/history') ||
      lower.endsWith('history.db') ||
      lower.endsWith('/browser.db') ||
      (lower.includes('/google/chrome/') && lower.endsWith('/history'));
    if (!isHistoryDb) continue;

    const key = `${r.domain}:${normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(r);
  }

  return refs;
}

export function queryMbdbMedia(mbdbPath: string): ManifestMediaEntry[] {
  return parseMbdbFile(mbdbPath)
    .filter((r) => {
      if (!isBackupMediaPath(r.relativePath)) return false;
      if (isBackupMusicDomainPath(r.relativePath)) return true;
      return isBackupCameraDomainPath(r.relativePath, r.domain);
    })
    .map((r) => ({
      fileID: r.fileID,
      domain: r.domain,
      relativePath: r.relativePath,
      fileBlob: null,
      source: classifyBackupMediaSource(r.relativePath),
      mbdbMeta: {
        size: r.size,
        mtimeMs: r.mtimeMs,
        protectionClass: r.protectionClass,
        wrappedKey: r.wrappedKey,
      },
    }));
}

export async function queryMbdbMediaAsync(mbdbPath: string): Promise<ManifestMediaEntry[]> {
  const records = await parseMbdbFileAsync(mbdbPath);
  return records
    .filter((r) => {
      if (!isBackupMediaPath(r.relativePath)) return false;
      if (isBackupMusicDomainPath(r.relativePath)) return true;
      return isBackupCameraDomainPath(r.relativePath, r.domain);
    })
    .map((r) => ({
      fileID: r.fileID,
      domain: r.domain,
      relativePath: r.relativePath,
      fileBlob: null,
      source: classifyBackupMediaSource(r.relativePath),
      mbdbMeta: {
        size: r.size,
        mtimeMs: r.mtimeMs,
        protectionClass: r.protectionClass,
        wrappedKey: r.wrappedKey,
      },
    }));
}
