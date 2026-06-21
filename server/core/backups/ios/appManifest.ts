import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import type { MbdbRecord } from './mbdb';
import { getMbdbRecords } from './mbdb';
import { getMdinfoRecords } from './mdinfo';
import { getMdbackupRecords } from './mdbackup';
import { parseIosBundleFromDomain } from '../phone/apps/registry';

export interface AppSandboxInfo {
  domain: string;
  bundleId: string;
  fileCount: number;
}

export interface AppFileListingOptions {
  limit?: number;
  offset?: number;
}

export interface AppFileListingEntry {
  name: string;
  relativePath: string;
  isDirectory: boolean;
  size?: number;
  mtimeMs?: number;
}

function normalizePrefix(pathPrefix: string): string {
  const n = pathPrefix.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!n) return '';
  return n.endsWith('/') ? n : `${n}/`;
}

function isAppDomain(domain: string): boolean {
  return domain.startsWith('AppDomain-') || domain.startsWith('AppDomainGroup-');
}

function shouldSkipAppPath(relativePath: string): boolean {
  const lower = relativePath.toLowerCase();
  return (
    lower.includes('/library/caches/') ||
    lower.includes('/tmp/') ||
    lower.endsWith('/cache') ||
    lower.includes('/.nomedia')
  );
}

function listDirectoryEntries(
  paths: { relativePath: string; size?: number; mtimeMs?: number }[],
  pathPrefix: string,
  opts: AppFileListingOptions,
): { entries: AppFileListingEntry[]; hasMore: boolean } {
  const prefix = normalizePrefix(pathPrefix);
  const limit = opts.limit ?? 200;
  const offset = opts.offset ?? 0;

  const dirs = new Map<string, AppFileListingEntry>();
  const files: AppFileListingEntry[] = [];

  for (const item of paths) {
    if (shouldSkipAppPath(item.relativePath)) continue;
    const rel = item.relativePath.replace(/\\/g, '/');
    if (prefix && !rel.startsWith(prefix)) continue;
    const remainder = prefix ? rel.slice(prefix.length) : rel;
    if (!remainder) continue;

    const slash = remainder.indexOf('/');
    if (slash === -1) {
      files.push({
        name: remainder,
        relativePath: rel,
        isDirectory: false,
        size: item.size,
        mtimeMs: item.mtimeMs,
      });
    } else {
      const dirName = remainder.slice(0, slash);
      const dirPath = prefix ? `${prefix}${dirName}` : dirName;
      if (!dirs.has(dirPath)) {
        dirs.set(dirPath, {
          name: dirName,
          relativePath: dirPath,
          isDirectory: true,
        });
      }
    }
  }

  const entries = [...dirs.values(), ...files].sort((a, b) => {
    if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  const slice = entries.slice(offset, offset + limit);
  return { entries: slice, hasMore: offset + limit < entries.length };
}

export function queryManifestAppSandboxes(manifestDb: ReadonlyDb): AppSandboxInfo[] {
  const rows = manifestDb
    .prepare(
      `SELECT domain, COUNT(*) AS fileCount
       FROM Files
       WHERE domain LIKE 'AppDomain-%' OR domain LIKE 'AppDomainGroup-%'
       GROUP BY domain
       ORDER BY domain`,
    )
    .all() as { domain: string; fileCount: number }[];

  return rows
    .filter((r) => isAppDomain(r.domain))
    .map((r) => ({
      domain: r.domain,
      bundleId: parseIosBundleFromDomain(r.domain),
      fileCount: r.fileCount,
    }));
}

export function queryManifestFilesInDomain(
  manifestDb: ReadonlyDb,
  domain: string,
  pathPrefix: string,
  opts: AppFileListingOptions = {},
): { entries: AppFileListingEntry[]; hasMore: boolean } {
  const prefix = normalizePrefix(pathPrefix);
  const likePattern = prefix ? `${prefix}%` : '%';

  const rows = manifestDb
    .prepare(
      `SELECT relativePath, file FROM Files
       WHERE domain = ? AND relativePath LIKE ?
       ORDER BY relativePath`,
    )
    .all(domain, likePattern) as { relativePath: string; file: Buffer | null }[];

  const paths = rows.map((r) => {
    let size: number | undefined;
    let mtimeMs: number | undefined;
    if (r.file && r.file.length >= 8) {
      try {
        size = r.file.readUInt32LE(0);
        mtimeMs = r.file.readUInt32LE(4) * 1000;
      } catch {
        // ignore malformed file blob
      }
    }
    return {
      relativePath: r.relativePath.replace(/\\/g, '/'),
      size,
      mtimeMs,
    };
  });

  return listDirectoryEntries(paths, pathPrefix, opts);
}

export function queryManifestAppPaths(manifestDb: ReadonlyDb, domain: string): string[] {
  const rows = manifestDb
    .prepare('SELECT relativePath FROM Files WHERE domain = ? ORDER BY relativePath')
    .all(domain) as { relativePath: string }[];
  return rows.map((r) => r.relativePath.replace(/\\/g, '/'));
}

export function listMbdbAppSandboxes(mbdbPath: string): AppSandboxInfo[] {
  const byDomain = new Map<string, number>();
  for (const rec of getMbdbRecords(mbdbPath)) {
    if (!isAppDomain(rec.domain) || !rec.relativePath) continue;
    byDomain.set(rec.domain, (byDomain.get(rec.domain) ?? 0) + 1);
  }
  return [...byDomain.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, fileCount]) => ({
      domain,
      bundleId: parseIosBundleFromDomain(domain),
      fileCount,
    }));
}

export function listMbdbFilesInDomain(
  mbdbPath: string,
  domain: string,
  pathPrefix: string,
  opts: AppFileListingOptions = {},
): { entries: AppFileListingEntry[]; hasMore: boolean } {
  const paths: { relativePath: string; size?: number; mtimeMs?: number }[] = [];
  for (const rec of getMbdbRecords(mbdbPath)) {
    if (rec.domain !== domain || !rec.relativePath) continue;
    paths.push({
      relativePath: rec.relativePath.replace(/\\/g, '/'),
      size: rec.size,
      mtimeMs: rec.mtimeMs,
    });
  }
  return listDirectoryEntries(paths, pathPrefix, opts);
}

export function listMdinfoAppSandboxes(backupRoot: string): AppSandboxInfo[] {
  const byDomain = new Map<string, number>();
  for (const rec of getMdinfoRecords(backupRoot)) {
    if (!isAppDomain(rec.domain) || !rec.relativePath) continue;
    byDomain.set(rec.domain, (byDomain.get(rec.domain) ?? 0) + 1);
  }
  return [...byDomain.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, fileCount]) => ({
      domain,
      bundleId: parseIosBundleFromDomain(domain),
      fileCount,
    }));
}

export function listMdinfoFilesInDomain(
  backupRoot: string,
  domain: string,
  pathPrefix: string,
  opts: AppFileListingOptions = {},
): { entries: AppFileListingEntry[]; hasMore: boolean } {
  const paths: { relativePath: string; size?: number; mtimeMs?: number }[] = [];
  for (const rec of getMdinfoRecords(backupRoot)) {
    if (rec.domain !== domain || !rec.relativePath) continue;
    paths.push({
      relativePath: rec.relativePath.replace(/\\/g, '/'),
      size: rec.size,
      mtimeMs: rec.mtimeMs,
    });
  }
  return listDirectoryEntries(paths, pathPrefix, opts);
}

export function listMdbackupAppSandboxes(backupRoot: string): AppSandboxInfo[] {
  const byDomain = new Map<string, number>();
  for (const rec of getMdbackupRecords(backupRoot)) {
    if (!isAppDomain(rec.domain) || !rec.relativePath) continue;
    byDomain.set(rec.domain, (byDomain.get(rec.domain) ?? 0) + 1);
  }
  return [...byDomain.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([domain, fileCount]) => ({
      domain,
      bundleId: parseIosBundleFromDomain(domain),
      fileCount,
    }));
}

export function listMdbackupFilesInDomain(
  backupRoot: string,
  domain: string,
  pathPrefix: string,
  opts: AppFileListingOptions = {},
): { entries: AppFileListingEntry[]; hasMore: boolean } {
  const paths: { relativePath: string; size?: number; mtimeMs?: number }[] = [];
  for (const rec of getMdbackupRecords(backupRoot)) {
    if (rec.domain !== domain || !rec.relativePath) continue;
    paths.push({
      relativePath: rec.relativePath.replace(/\\/g, '/'),
      size: rec.size,
      mtimeMs: rec.mtimeMs,
    });
  }
  return listDirectoryEntries(paths, pathPrefix, opts);
}

export function mbdbRecordsForDomain(mbdbPath: string, domain: string): MbdbRecord[] {
  return getMbdbRecords(mbdbPath).filter((r) => r.domain === domain && r.relativePath);
}
