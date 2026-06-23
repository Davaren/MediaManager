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

export interface MdbackupRecord {
  fileID: string;
  domain: string;
  relativePath: string;
  size: number;
  mtimeMs: number;
}

interface ManifestFileMeta {
  Domain?: string;
  FileLength?: number;
  ModificationTime?: Date | number;
}

function toBuffer(raw: unknown): Buffer | null {
  if (raw == null) return null;
  if (Buffer.isBuffer(raw)) return raw;
  if (raw instanceof Uint8Array) return Buffer.from(raw);
  return null;
}

function modificationTimeToMs(raw: unknown): number {
  if (raw instanceof Date) return raw.getTime();
  if (typeof raw === 'number' && Number.isFinite(raw)) {
    return raw > 1e12 ? raw : raw * 1000;
  }
  return Date.now();
}

function parseManifestFilesIndex(backupRoot: string): Map<string, ManifestFileMeta> {
  const manifestPath = path.join(backupRoot, 'Manifest.plist');
  const outer = readPlistFile(manifestPath);
  const dataBuf = toBuffer(outer.Data);
  if (!dataBuf) return new Map();

  const inner = tryParsePlistBytes(dataBuf);
  if (!inner || typeof inner.Files !== 'object' || inner.Files == null) return new Map();

  const files = inner.Files as Record<string, ManifestFileMeta>;
  return new Map(Object.entries(files));
}

/** Normalize paths from legacy mdbackup plists (~ prefix, device-root aliases). */
export function normalizeMdbackupRelativePath(relativePath: string): string {
  let p = relativePath.replace(/\\/g, '/');
  if (p.startsWith('~/')) p = p.slice(2);
  const mobilePrefix = 'private/var/mobile/';
  if (p.startsWith(mobilePrefix)) p = p.slice(mobilePrefix.length);
  return p;
}

function parseMdbackupPath(mdbackupPath: string): string | null {
  try {
    const plist = readPlistFile(mdbackupPath);
    const relativePath = normalizeMdbackupRelativePath(String(plist.Path ?? ''));
    return relativePath || null;
  } catch {
    return null;
  }
}

const mdbackupRecordCache = new Map<string, MdbackupRecord[]>();
const MDBACKUP_PARSE_YIELD_EVERY = 500;

export function getMdbackupRecords(backupRoot: string): MdbackupRecord[] {
  const key = path.resolve(backupRoot).toLowerCase();
  let cached = mdbackupRecordCache.get(key);
  if (cached) return cached;

  const fileIndex = parseManifestFilesIndex(backupRoot);
  const records: MdbackupRecord[] = [];

  let entries: string[];
  try {
    entries = fs.readdirSync(backupRoot);
  } catch {
    return [];
  }

  for (const name of entries) {
    if (!name.toLowerCase().endsWith('.mdbackup')) continue;
    const fileID = name.slice(0, -'.mdbackup'.length);
    const meta = fileIndex.get(fileID);
    const relativePath = parseMdbackupPath(path.join(backupRoot, name));
    if (!relativePath) continue;

    const domain = String(meta?.Domain ?? 'HomeDomain');
    const size =
      typeof meta?.FileLength === 'number' && meta.FileLength >= 0
        ? meta.FileLength
        : (() => {
            try {
              return fs.statSync(path.join(backupRoot, name)).size;
            } catch {
              return 0;
            }
          })();
    const mtimeMs = modificationTimeToMs(meta?.ModificationTime);

    records.push({
      fileID,
      domain,
      relativePath,
      size,
      mtimeMs,
    });
  }

  mdbackupRecordCache.set(key, records);
  return records;
}

export async function getMdbackupRecordsAsync(backupRoot: string): Promise<MdbackupRecord[]> {
  const key = path.resolve(backupRoot).toLowerCase();
  const cached = mdbackupRecordCache.get(key);
  if (cached) return cached;

  await yieldEventLoop();
  const fileIndex = parseManifestFilesIndex(backupRoot);
  const records: MdbackupRecord[] = [];

  let entries: string[];
  try {
    entries = await fs.promises.readdir(backupRoot);
  } catch {
    return [];
  }

  let parsed = 0;
  for (const name of entries) {
    if (!name.toLowerCase().endsWith('.mdbackup')) continue;
    const fileID = name.slice(0, -'.mdbackup'.length);
    const meta = fileIndex.get(fileID);
    const relativePath = parseMdbackupPath(path.join(backupRoot, name));
    if (!relativePath) continue;

    const domain = String(meta?.Domain ?? 'HomeDomain');
    let size =
      typeof meta?.FileLength === 'number' && meta.FileLength >= 0 ? meta.FileLength : 0;
    if (size <= 0) {
      try {
        size = (await fs.promises.stat(path.join(backupRoot, name))).size;
      } catch {
        size = 0;
      }
    }
    const mtimeMs = modificationTimeToMs(meta?.ModificationTime);

    records.push({
      fileID,
      domain,
      relativePath,
      size,
      mtimeMs,
    });

    parsed++;
    if (parsed % MDBACKUP_PARSE_YIELD_EVERY === 0) {
      await yieldEventLoop();
    }
  }

  mdbackupRecordCache.set(key, records);
  return records;
}

export function resolveMdbackupBlobPath(backupRoot: string, fileID: string): string | null {
  const mdbackup = path.join(backupRoot, `${fileID}.mdbackup`);
  return fs.existsSync(mdbackup) ? mdbackup : null;
}

export function readMdbackupData(backupRoot: string, fileID: string): Buffer | null {
  const mdbackupPath = resolveMdbackupBlobPath(backupRoot, fileID);
  if (!mdbackupPath) return null;
  try {
    const plist = readPlistFile(mdbackupPath);
    return toBuffer(plist.Data);
  } catch {
    return null;
  }
}

function mdbackupPathsEqual(a: string, b: string): boolean {
  return normalizeMdbackupRelativePath(a) === normalizeMdbackupRelativePath(b);
}

export function findMdbackupFile(
  backupRoot: string,
  relativePath: string,
  domain = 'HomeDomain',
): MdbackupRecord | null {
  const records = getMdbackupRecords(backupRoot);
  return (
    records.find((r) => r.domain === domain && mdbackupPathsEqual(r.relativePath, relativePath)) ??
    records.find((r) => mdbackupPathsEqual(r.relativePath, relativePath)) ??
    null
  );
}

export function findMdbackupFileLike(
  backupRoot: string,
  pathPattern: string,
  domain = 'HomeDomain',
): MdbackupRecord | null {
  const needle = pathPattern.replace(/%/g, '').replace(/\\/g, '/').toLowerCase();
  return (
    getMdbackupRecords(backupRoot).find((r) => {
      if (r.domain !== domain) return false;
      return r.relativePath.replace(/\\/g, '/').toLowerCase().includes(needle);
    }) ?? null
  );
}

export function findMdbackupMailFile(backupRoot: string): MdbackupRecord | null {
  return (
    getMdbackupRecords(backupRoot).find((r) => {
      const normalized = r.relativePath.replace(/\\/g, '/');
      return (
        normalized.includes('Envelope Index') || normalized.endsWith('EnvelopeIndex')
      );
    }) ?? null
  );
}

function mapMdbackupMediaRecords(records: MdbackupRecord[]): ManifestMediaEntry[] {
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

export function queryMdbackupMedia(backupRoot: string): ManifestMediaEntry[] {
  return mapMdbackupMediaRecords(getMdbackupRecords(backupRoot));
}

export async function queryMdbackupMediaAsync(backupRoot: string): Promise<ManifestMediaEntry[]> {
  const records = await getMdbackupRecordsAsync(backupRoot);
  return mapMdbackupMediaRecords(records);
}

export function queryMdbackupBrowserHistoryRefs(backupRoot: string): MdbackupRecord[] {
  const seen = new Set<string>();
  const refs: MdbackupRecord[] = [];

  for (const r of getMdbackupRecords(backupRoot)) {
    const normalized = r.relativePath.replace(/\\/g, '/');
    const lower = normalized.toLowerCase();
    if (lower.includes('favicon') || lower.includes('web data') || lower.includes('cookies')) {
      continue;
    }
    if (lower.includes('callhistory') || lower.includes('call_history')) continue;
    const isHistory =
      lower.endsWith('/history') ||
      lower.endsWith('history.db') ||
      lower.endsWith('history.plist') ||
      lower.endsWith('/browser.db') ||
      (lower.includes('/google/chrome/') && lower.endsWith('/history'));
    if (!isHistory) continue;

    const key = `${r.domain}:${normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push(r);
  }

  return refs;
}

const ATTACHMENT_GUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

/** Match an SMS attachment record when sms.db path differs slightly from manifest path. */
export function matchMdbackupAttachmentRecord(
  records: MdbackupRecord[],
  storagePath: string,
): MdbackupRecord | null {
  const normalized = normalizeMdbackupRelativePath(storagePath);
  for (const domain of ['HomeDomain', 'MediaDomain'] as const) {
    const exact = records.find(
      (r) => r.domain === domain && mdbackupPathsEqual(r.relativePath, normalized),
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

export function findMdbackupAttachmentFile(
  backupRoot: string,
  storagePath: string,
): MdbackupRecord | null {
  return matchMdbackupAttachmentRecord(getMdbackupRecords(backupRoot), storagePath);
}
