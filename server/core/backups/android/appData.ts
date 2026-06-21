import * as fs from 'fs';
import * as path from 'path';
import { Readable } from 'stream';
import * as tar from 'tar';
import { extractAbTarBuffer } from './abExtract';
import { safeExtractPath } from './mediaWalk';
import {
  androidPackageForKind,
  classifyAppKind,
  displayNameForApp,
} from '../phone/apps/registry';
import type { PhoneAppFileEntry, PhoneAppKind, PhoneAppSummary } from '../../../../src/shared/types';

export interface TarEntryIndex {
  path: string;
  size: number;
  type: string;
}

export interface AndroidAppInfo {
  packageId: string;
  fileCount: number;
}

const APP_INDEX_FILE = 'app-tar-index.json';

function normalizePrefix(pathPrefix: string): string {
  const n = pathPrefix.replace(/\\/g, '/').replace(/^\/+/, '');
  if (!n) return '';
  return n.endsWith('/') ? n : `${n}/`;
}

function shouldSkipAppPath(relativePath: string): boolean {
  const lower = relativePath.toLowerCase();
  return lower.includes('/cache/') || lower.includes('/.thumbnails/') || lower.includes('/code_cache/');
}

function appsDirForSession(extractDir: string): string {
  return path.join(extractDir, 'apps');
}

export function appIndexPath(cacheDir: string): string {
  return path.join(cacheDir, APP_INDEX_FILE);
}

export async function indexAbTarEntries(
  abPath: string,
  cacheDir: string,
  password?: string,
): Promise<TarEntryIndex[]> {
  const outPath = appIndexPath(cacheDir);
  if (fs.existsSync(outPath)) {
    try {
      return JSON.parse(fs.readFileSync(outPath, 'utf8')) as TarEntryIndex[];
    } catch {
      // rebuild
    }
  }

  const tarBuf = extractAbTarBuffer(abPath, password);
  const entries = await walkTarIndex(tarBuf);
  fs.writeFileSync(outPath, JSON.stringify(entries), 'utf8');
  return entries;
}

async function walkTarIndex(tarBuf: Buffer): Promise<TarEntryIndex[]> {
  const entries: TarEntryIndex[] = [];
  return new Promise((resolve, reject) => {
    const stream = Readable.from(tarBuf);
    const parser = new tar.Parser({
      onReadEntry: (entry: tar.ReadEntry) => {
        entries.push({
          path: safeExtractPath(entry.path),
          size: entry.size ?? 0,
          type: entry.type ?? 'File',
        });
        entry.resume();
      },
    });
    stream.pipe(parser);
    parser.on('end', () => resolve(entries));
    parser.on('error', reject);
    stream.on('error', reject);
  });
}

export async function extractAbEntry(
  abPath: string,
  entryPath: string,
  destPath: string,
  password?: string,
): Promise<void> {
  const normalized = safeExtractPath(entryPath);
  const tarBuf = extractAbTarBuffer(abPath, password);
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  await new Promise<void>((resolve, reject) => {
    const stream = Readable.from(tarBuf);
    let found = false;
    const parser = new tar.Parser({
      filter: (p: string) => safeExtractPath(p) === normalized,
      onReadEntry: (entry: tar.ReadEntry) => {
        if (entry.type !== 'File') {
          entry.resume();
          return;
        }
        found = true;
        const ws = fs.createWriteStream(destPath);
        entry.pipe(ws);
        ws.on('finish', () => {
          entry.resume();
          resolve();
        });
        ws.on('error', reject);
      },
    });
    stream.pipe(parser);
    parser.on('end', () => {
      if (!found) reject(new Error(`Tar entry not found: ${entryPath}`));
    });
    parser.on('error', reject);
    stream.on('error', reject);
  });
}

function packageFromAppPath(tarPath: string): string | null {
  const normalized = tarPath.replace(/\\/g, '/');
  const match = normalized.match(/^apps\/([^/]+)\//);
  return match?.[1] ?? null;
}

export function listAndroidAppsFromTarIndex(index: TarEntryIndex[]): AndroidAppInfo[] {
  const counts = new Map<string, number>();
  for (const entry of index) {
    if (entry.type !== 'File') continue;
    const pkg = packageFromAppPath(entry.path);
    if (!pkg) continue;
    counts.set(pkg, (counts.get(pkg) ?? 0) + 1);
  }
  return [...counts.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([packageId, fileCount]) => ({ packageId, fileCount }));
}

export function listAndroidAppsFromFolder(extractDir: string): AndroidAppInfo[] {
  const appsDir = appsDirForSession(extractDir);
  if (!fs.existsSync(appsDir)) return [];

  const result: AndroidAppInfo[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(appsDir, { withFileTypes: true });
  } catch {
    return [];
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const pkgDir = path.join(appsDir, entry.name);
    const fileCount = countFilesRecursive(pkgDir);
    if (fileCount > 0) {
      result.push({ packageId: entry.name, fileCount });
    }
  }
  return result.sort((a, b) => a.packageId.localeCompare(b.packageId));
}

function countFilesRecursive(dir: string): number {
  let count = 0;
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return 0;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) count += countFilesRecursive(full);
    else if (entry.isFile()) count++;
  }
  return count;
}

function listDirectoryFromPaths(
  paths: { relativePath: string; size?: number; mtimeMs?: number }[],
  pathPrefix: string,
  limit: number,
  offset: number,
): { entries: PhoneAppFileEntry[]; hasMore: boolean } {
  const prefix = normalizePrefix(pathPrefix);
  const dirs = new Map<string, PhoneAppFileEntry>();
  const files: PhoneAppFileEntry[] = [];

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
        dirs.set(dirPath, { name: dirName, relativePath: dirPath, isDirectory: true });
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

export function listAndroidAppFilesFromTarIndex(
  index: TarEntryIndex[],
  packageId: string,
  pathPrefix: string,
  opts: { limit?: number; offset?: number } = {},
): { entries: PhoneAppFileEntry[]; hasMore: boolean } {
  const basePrefix = `apps/${packageId}/`;
  const innerPrefix = normalizePrefix(pathPrefix);
  const fullPrefix = `${basePrefix}${innerPrefix}`;

  const paths: { relativePath: string; size?: number }[] = [];
  for (const entry of index) {
    if (entry.type !== 'File') continue;
    const rel = entry.path.replace(/\\/g, '/');
    if (!rel.startsWith(basePrefix)) continue;
    if (innerPrefix && !rel.startsWith(fullPrefix)) continue;
    const appRelative = rel.slice(basePrefix.length);
    if (shouldSkipAppPath(appRelative)) continue;
    paths.push({ relativePath: appRelative, size: entry.size });
  }

  return listDirectoryFromPaths(paths, pathPrefix, opts.limit ?? 200, opts.offset ?? 0);
}

export function listAndroidAppFilesFromFolder(
  extractDir: string,
  packageId: string,
  pathPrefix: string,
  opts: { limit?: number; offset?: number } = {},
): { entries: PhoneAppFileEntry[]; hasMore: boolean } {
  const appRoot = path.join(appsDirForSession(extractDir), packageId);
  const inner = normalizePrefix(pathPrefix).replace(/\/$/, '');
  const targetDir = inner ? path.join(appRoot, inner) : appRoot;

  const paths: { relativePath: string; size?: number; mtimeMs?: number }[] = [];
  collectAppPaths(appRoot, targetDir, inner, paths);
  return listDirectoryFromPaths(paths, pathPrefix, opts.limit ?? 200, opts.offset ?? 0);
}

function collectAppPaths(
  appRoot: string,
  dir: string,
  relPrefix: string,
  out: { relativePath: string; size?: number; mtimeMs?: number }[],
): void {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    const rel = relPrefix ? `${relPrefix}/${entry.name}` : entry.name;
    if (shouldSkipAppPath(rel)) continue;

    if (entry.isDirectory()) {
      collectAppPaths(appRoot, full, rel, out);
    } else if (entry.isFile()) {
      try {
        const stat = fs.statSync(full);
        out.push({ relativePath: rel.replace(/\\/g, '/'), size: stat.size, mtimeMs: stat.mtimeMs });
      } catch {
        out.push({ relativePath: rel.replace(/\\/g, '/'), });
      }
    }
  }
}

export function androidAppSummaries(apps: AndroidAppInfo[]): PhoneAppSummary[] {
  return apps.map((app) => {
    const kind = classifyAppKind(app.packageId);
    return {
      id: app.packageId,
      displayName: displayNameForApp(app.packageId, kind),
      kind,
      platform: 'android',
      fileCount: app.fileCount,
    };
  });
}

export function resolveAndroidAppFileOnDisk(
  extractDir: string,
  packageId: string,
  relativePath: string,
): string {
  const rel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const full = path.join(appsDirForSession(extractDir), packageId, rel);
  if (!fs.existsSync(full)) throw new Error('App file not found on disk.');
  return full;
}

export function androidAppsExtractDir(extractDir: string, packageId: string): string {
  return path.join(appsDirForSession(extractDir), packageId);
}

export function findAndroidAppTarPath(
  index: TarEntryIndex[],
  packageId: string,
  relativePath: string,
): string | null {
  const rel = relativePath.replace(/\\/g, '/').replace(/^\/+/, '');
  const tarPath = `apps/${packageId}/${rel}`;
  return index.some((e) => e.type === 'File' && e.path.replace(/\\/g, '/') === tarPath)
    ? tarPath
    : null;
}

export function hasAndroidAppPackage(apps: AndroidAppInfo[], kind: PhoneAppKind): boolean {
  if (kind === 'generic') return false;
  const packages = apps.map((a) => a.packageId);
  return !!androidPackageForKind(kind, packages);
}
