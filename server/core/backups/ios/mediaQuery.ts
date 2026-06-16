import type { BackupMediaSource } from '../../../../src/shared/types';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import {
  classifyBackupMediaSource,
  isBackupCameraDomainPath,
  isBackupMediaPath,
  isBackupMusicDomainPath,
} from '../mediaPaths';

function asBuffer(value: unknown): Buffer | null {
  if (value == null) return null;
  if (Buffer.isBuffer(value)) return value;
  if (value instanceof Uint8Array) return Buffer.from(value);
  return null;
}

export interface ManifestMediaEntry {
  fileID: string;
  domain: string;
  relativePath: string;
  fileBlob: Buffer | null;
  source: BackupMediaSource;
  mbdbMeta?: {
    size: number;
    mtimeMs: number;
    protectionClass?: number;
    wrappedKey?: Buffer;
  };
}

export function queryManifestMedia(manifestDb: ReadonlyDb): ManifestMediaEntry[] {
  const rows = manifestDb
    .prepare(
      `SELECT fileID, domain, relativePath, file
       FROM Files
       WHERE (
         domain IN ('CameraRollDomain', 'MediaDomain')
         OR relativePath LIKE 'Media/DCIM/%'
         OR relativePath LIKE 'Library/SMS/Attachments/%'
         OR relativePath LIKE 'iTunes_Control/Music/%'
         OR relativePath LIKE 'MusicLibrary/%'
       )`,
    )
    .all() as { fileID: string; domain: string; relativePath: string; file: Buffer | null }[];

  return rows
    .filter((r) => {
      if (!r.fileID || !r.relativePath || !isBackupMediaPath(r.relativePath)) return false;
      const normalized = r.relativePath.replace(/\\/g, '/');
      if (isBackupMusicDomainPath(normalized)) return true;
      return isBackupCameraDomainPath(normalized, r.domain);
    })
    .map((r) => ({
      fileID: r.fileID,
      domain: r.domain,
      relativePath: r.relativePath.replace(/\\/g, '/'),
      fileBlob: asBuffer(r.file),
      source: classifyBackupMediaSource(r.relativePath),
    }));
}

export function findManifestFile(
  manifestDb: ReadonlyDb,
  relativePath: string,
  domain = 'HomeDomain',
): { fileID: string; fileBlob: Buffer | null } | null {
  const row = manifestDb
    .prepare('SELECT fileID, file FROM Files WHERE domain = ? AND relativePath = ?')
    .get(domain, relativePath) as { fileID: string; file: Buffer | null } | undefined;
  return row ? { fileID: row.fileID, fileBlob: asBuffer(row.file) } : null;
}

export function findManifestFileLike(
  manifestDb: ReadonlyDb,
  pathPattern: string,
  domain = 'HomeDomain',
): { fileID: string; relativePath: string; fileBlob: Buffer | null } | null {
  const row = manifestDb
    .prepare(
      `SELECT fileID, relativePath, file FROM Files
       WHERE domain = ? AND relativePath LIKE ?
       ORDER BY length(relativePath) ASC LIMIT 1`,
    )
    .get(domain, pathPattern) as
    | { fileID: string; relativePath: string; file: Buffer | null }
    | undefined;
  return row
    ? { fileID: row.fileID, relativePath: row.relativePath, fileBlob: asBuffer(row.file) }
    : null;
}

export function findManifestMailDb(
  manifestDb: ReadonlyDb,
): { fileID: string; relativePath: string; fileBlob: Buffer | null; domain: string } | null {
  const row = manifestDb
    .prepare(
      `SELECT fileID, relativePath, file, domain FROM Files
       WHERE relativePath LIKE '%Envelope Index' OR relativePath LIKE '%EnvelopeIndex'
       ORDER BY length(relativePath) DESC LIMIT 1`,
    )
    .get() as
    | { fileID: string; relativePath: string; file: Buffer | null; domain: string }
    | undefined;
  return row ?? null;
}

export interface ManifestBrowserHistoryRef {
  fileID: string;
  domain: string;
  relativePath: string;
  fileBlob: Buffer | null;
}

export function queryManifestBrowserHistoryRefs(manifestDb: ReadonlyDb): ManifestBrowserHistoryRef[] {
  const rows = manifestDb
    .prepare(
      `SELECT fileID, domain, relativePath, file FROM Files
       WHERE lower(relativePath) LIKE '%/history'
          OR lower(relativePath) LIKE '%history.db'
          OR lower(relativePath) LIKE '%/browser.db'
          OR lower(relativePath) LIKE '%/google/chrome/%/history'
          OR lower(relativePath) LIKE '%samsungbrowser%history%'
          OR lower(relativePath) LIKE '%com.android.browser%'
       ORDER BY relativePath`,
    )
    .all() as { fileID: string; domain: string; relativePath: string; file: Buffer | null }[];

  const seen = new Set<string>();
  const refs: ManifestBrowserHistoryRef[] = [];

  for (const row of rows) {
    if (!row.fileID || !row.relativePath) continue;
    const normalized = row.relativePath.replace(/\\/g, '/');
    const lower = normalized.toLowerCase();
    if (lower.includes('favicon') || lower.includes('web data') || lower.includes('cookies')) {
      continue;
    }
    const isHistoryDb =
      lower.endsWith('/history') ||
      lower.endsWith('history.db') ||
      lower.endsWith('/browser.db') ||
      lower.includes('/google/chrome/') && lower.endsWith('/history');
    if (!isHistoryDb) continue;

    const key = `${row.domain}:${normalized}`;
    if (seen.has(key)) continue;
    seen.add(key);
    refs.push({
      fileID: row.fileID,
      domain: row.domain,
      relativePath: normalized,
      fileBlob: asBuffer(row.file),
    });
  }

  return refs;
}
