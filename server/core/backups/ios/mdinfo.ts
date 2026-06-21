import * as fs from 'fs';
import * as path from 'path';
import type { ManifestMediaEntry } from './mediaQuery';
import { yieldEventLoop } from '../../asyncUtils';
import { readPlistFile, tryParsePlistBytes } from './plistUtil';
import {
  classifyBackupMediaSource,
  isBackupCameraDomainPath,
  isBackupMediaPath,
  isBackupMusicDomainPath,
} from '../mediaPaths';

export interface MdinfoRecord {
  fileID: string;
  domain: string;
  relativePath: string;
  size: number;
  mtimeMs: number;
}

function toBuffer(raw: unknown): Buffer | null {
  if (raw == null) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  return null;
}

function parseMdinfoMetadata(mdinfoPath: string): Pick<MdinfoRecord, 'domain' | 'relativePath'> | null {
  try {
    const outer = readPlistFile(mdinfoPath);
    const metaBuf = toBuffer(outer.Metadata);
    if (!metaBuf) return null;
    const meta = tryParsePlistBytes(metaBuf);
    if (!meta) return null;
    const relativePath = String(meta.Path ?? '').replace(/\\/g, '/');
    const domain = String(meta.Domain ?? '');
    if (!relativePath || !domain) return null;
    return { domain, relativePath };
  } catch {
    return null;
  }
}

const mdinfoRecordCache = new Map<string, MdinfoRecord[]>();
const MDINFO_PARSE_YIELD_EVERY = 500;

export function getMdinfoRecords(backupRoot: string): MdinfoRecord[] {
  const key = path.resolve(backupRoot).toLowerCase();
  let cached = mdinfoRecordCache.get(key);
  if (cached) return cached;

  const records: MdinfoRecord[] = [];
  let entries: string[];
  try {
    entries = fs.readdirSync(backupRoot);
  } catch {
    return [];
  }

  for (const name of entries) {
    if (!name.toLowerCase().endsWith('.mdinfo')) continue;
    const fileID = name.slice(0, -'.mdinfo'.length);
    const meta = parseMdinfoMetadata(path.join(backupRoot, name));
    if (!meta) continue;

    const mddataPath = path.join(backupRoot, `${fileID}.mddata`);
    let size = 0;
    let mtimeMs = Date.now();
    try {
      const stat = fs.statSync(mddataPath);
      size = stat.size;
      mtimeMs = stat.mtimeMs;
    } catch {
      continue;
    }

    records.push({
      fileID,
      domain: meta.domain,
      relativePath: meta.relativePath,
      size,
      mtimeMs,
    });
  }

  mdinfoRecordCache.set(key, records);
  return records;
}

export async function getMdinfoRecordsAsync(backupRoot: string): Promise<MdinfoRecord[]> {
  const key = path.resolve(backupRoot).toLowerCase();
  const cached = mdinfoRecordCache.get(key);
  if (cached) return cached;

  await yieldEventLoop();
  const records: MdinfoRecord[] = [];
  let entries: string[];
  try {
    entries = await fs.promises.readdir(backupRoot);
  } catch {
    return [];
  }

  let parsed = 0;
  for (const name of entries) {
    if (!name.toLowerCase().endsWith('.mdinfo')) continue;
    const fileID = name.slice(0, -'.mdinfo'.length);
    const meta = parseMdinfoMetadata(path.join(backupRoot, name));
    if (!meta) continue;

    const mddataPath = path.join(backupRoot, `${fileID}.mddata`);
    let size = 0;
    let mtimeMs = Date.now();
    try {
      const stat = await fs.promises.stat(mddataPath);
      size = stat.size;
      mtimeMs = stat.mtimeMs;
    } catch {
      continue;
    }

    records.push({
      fileID,
      domain: meta.domain,
      relativePath: meta.relativePath,
      size,
      mtimeMs,
    });

    parsed++;
    if (parsed % MDINFO_PARSE_YIELD_EVERY === 0) {
      await yieldEventLoop();
    }
  }

  mdinfoRecordCache.set(key, records);
  return records;
}

export function resolveMdinfoBlobPath(backupRoot: string, fileID: string): string | null {
  const mddata = path.join(backupRoot, `${fileID}.mddata`);
  return fs.existsSync(mddata) ? mddata : null;
}

export function findMdinfoFile(
  backupRoot: string,
  relativePath: string,
  domain = 'HomeDomain',
): MdinfoRecord | null {
  const normalized = relativePath.replace(/\\/g, '/');
  return (
    getMdinfoRecords(backupRoot).find(
      (r) => r.domain === domain && r.relativePath === normalized,
    ) ?? null
  );
}

export function findMdinfoFileLike(
  backupRoot: string,
  pathPattern: string,
  domain = 'HomeDomain',
): MdinfoRecord | null {
  const needle = pathPattern.replace(/%/g, '').replace(/\\/g, '/').toLowerCase();
  return (
    getMdinfoRecords(backupRoot).find((r) => {
      if (r.domain !== domain) return false;
      return r.relativePath.replace(/\\/g, '/').toLowerCase().includes(needle);
    }) ?? null
  );
}

export function findMdinfoMailFile(backupRoot: string): MdinfoRecord | null {
  return (
    getMdinfoRecords(backupRoot).find((r) => {
      const normalized = r.relativePath.replace(/\\/g, '/');
      return (
        normalized.includes('Envelope Index') || normalized.endsWith('EnvelopeIndex')
      );
    }) ?? null
  );
}

function mapMdinfoMediaRecords(records: MdinfoRecord[]): ManifestMediaEntry[] {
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
      },
    }));
}

export function queryMdinfoMedia(backupRoot: string): ManifestMediaEntry[] {
  return mapMdinfoMediaRecords(getMdinfoRecords(backupRoot));
}

export async function queryMdinfoMediaAsync(backupRoot: string): Promise<ManifestMediaEntry[]> {
  const records = await getMdinfoRecordsAsync(backupRoot);
  return mapMdinfoMediaRecords(records);
}

export function queryMdinfoBrowserHistoryRefs(backupRoot: string): MdinfoRecord[] {
  const seen = new Set<string>();
  const refs: MdinfoRecord[] = [];

  for (const r of getMdinfoRecords(backupRoot)) {
    const normalized = r.relativePath.replace(/\\/g, '/');
    const lower = normalized.toLowerCase();
    if (lower.includes('favicon') || lower.includes('web data') || lower.includes('cookies')) {
      continue;
    }
    if (lower.includes('callhistory') || lower.includes('call_history')) continue;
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
