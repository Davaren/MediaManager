import { backupPhotoId as sharedBackupPhotoId } from '../handlers/shared/backupPhotoId';
import * as fs from 'fs';
import * as path from 'path';
import * as tar from 'tar';
import { Readable } from 'stream';
import type { ManagedLocation, ScanProgress } from '../../../../src/shared/types';
import { photoTimestampsFromStat } from '../../../../src/shared/photoDate';
import type { PhotoIndex } from '../../store';
import { getMetadataStore } from '../../metadata';
import { mediaKind, shouldReportScanProgress, formatScanFolder, finishCancelledScan } from '../../scanner';
import type { ScanLocationOptions } from '../../scanner';
import type { AndroidAbSession } from '../types';
import { ensureBackupCacheDir, getBackupSession } from '../session';
import { extractAbTarBuffer } from './abExtract';
import { parseAbHeader } from './abHeader';
import {
  classifyAndroidPath,
  phoneDbCategoryFromPath,
  safeExtractPath,
  shouldExtractPhoneDbEntry,
  shouldExtractTarEntry,
} from './mediaWalk';
import {
  enrichAndroidMessageName,
  loadAndroidMmsAttachmentMeta,
  lookupAndroidMmsMeta,
} from './smsDb';
import { finishLocationScanWithLivePhotoLink } from '../../livePhotoLink';

export function backupPhotoId(locationId: string, relativePath: string): string {
  return sharedBackupPhotoId('android-ab', locationId, relativePath);
}

export function androidPhoneDbDir(extractDir: string): string {
  return path.join(extractDir, 'phone-db');
}

export function findAndroidPhoneDb(extractDir: string, category: string): string | null {
  const dbDir = androidPhoneDbDir(extractDir);
  if (!fs.existsSync(dbDir)) return null;
  let found: string | null = null;
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const rel = path.relative(dbDir, full).replace(/\\/g, '/');
        if (phoneDbCategoryFromPath(rel) === category) found = full;
      }
    }
  };
  walk(dbDir);
  return found;
}

export async function prepareAndroidSession(
  abPath: string,
  locationId: string,
  password?: string,
): Promise<AndroidAbSession> {
  const header = parseAbHeader(fs.readFileSync(abPath).subarray(0, 24));
  const extractDir = path.join(ensureBackupCacheDir(locationId), 'extracted');
  fs.mkdirSync(extractDir, { recursive: true });

  const tarBuf = extractAbTarBuffer(abPath, password);
  await extractFromTar(tarBuf, extractDir);

  return {
    type: 'android',
    handlerId: 'android-ab',
    abPath,
    encrypted: header.encryption === 'AES-256',
    password,
    extractDir,
  };
}

function shouldExtractEntry(entryPath: string): 'media' | 'phone-db' | false {
  if (shouldExtractTarEntry(entryPath)) return 'media';
  if (shouldExtractPhoneDbEntry(entryPath)) return 'phone-db';
  return false;
}

async function extractFromTar(tarBuf: Buffer, destDir: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const stream = Readable.from(tarBuf);
    const parser = new tar.Parser({
      filter: (p: string) => !!shouldExtractEntry(p),
      onReadEntry: (entry: tar.ReadEntry) => {
        if (entry.type !== 'File') {
          entry.resume();
          return;
        }
        const rel = safeExtractPath(entry.path);
        const kind = shouldExtractEntry(entry.path);
        const outPath =
          kind === 'phone-db'
            ? path.join(androidPhoneDbDir(destDir), rel)
            : path.join(destDir, rel);
        fs.mkdirSync(path.dirname(outPath), { recursive: true });
        const ws = fs.createWriteStream(outPath);
        entry.pipe(ws);
        ws.on('finish', () => entry.resume());
        ws.on('error', reject);
      },
    });
    stream.pipe(parser);
    parser.on('end', resolve);
    parser.on('error', reject);
    stream.on('error', reject);
  });
}

async function* walkMedia(dir: string, base: string): AsyncGenerator<{ full: string; rel: string }> {
  let entries: fs.Dirent[];
  try {
    entries = await fs.promises.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === 'phone-db') continue;
      yield* walkMedia(full, base);
    } else if (entry.isFile() && shouldExtractTarEntry(entry.name)) {
      yield { full, rel: path.relative(base, full).replace(/\\/g, '/') };
    }
  }
}

export async function scanAndroidBackup(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  options: ScanLocationOptions = {},
): Promise<void> {
  const session = getBackupSession(location.id) as AndroidAbSession | undefined;
  if (!session) throw new Error('Android backup session not initialized');

  let mmsMeta = new Map<string, import('./smsDb').AndroidMmsAttachmentMeta>();
  const smsDbPath = findAndroidPhoneDb(session.extractDir, 'sms');
  if (smsDbPath) {
    try {
      mmsMeta = loadAndroidMmsAttachmentMeta(smsDbPath);
    } catch {
      // optional enrichment
    }
  }

  const seen = new Set<string>();
  let found = 0;
  let processed = 0;

  for await (const { full, rel } of walkMedia(session.extractDir, session.extractDir)) {
    if (options.shouldCancel?.()) {
      finishCancelledScan(location, index, onProgress, {
        found,
        processed,
        currentFolder: formatScanFolder(session.extractDir, path.dirname(full)),
      });
      return;
    }

    found++;
    const id = backupPhotoId(location.id, rel);
    seen.add(id);

    let stat: fs.Stats;
    try {
      stat = await fs.promises.stat(full);
    } catch {
      continue;
    }

    const ext = path.extname(full).toLowerCase();
    const source = classifyAndroidPath(rel);
    const mms = source === 'messages' ? lookupAndroidMmsMeta(mmsMeta, rel) : undefined;
    const naming = enrichAndroidMessageName(rel, mms, source);

    const existing = index.get(id);
    const mtime = naming.mtimeMs ?? stat.mtimeMs;
    const timestamps = photoTimestampsFromStat(stat);
    getMetadataStore().ensureDefaultDateTaken(id, { ...timestamps, mtimeMs: mtime });
    if (existing && existing.size === stat.size && existing.mtimeMs === mtime) {
      processed++;
      continue;
    }

    if (existing) index.hashStore.clearHashesForPhoto(id);

    index.upsert({
      id,
      path: full,
      locationId: location.id,
      name: naming.name,
      ext,
      kind: mediaKind(ext),
      size: stat.size,
      mtimeMs: mtime,
      birthtimeMs: timestamps.birthtimeMs,
      backupRef: {
        fileID: rel,
        relativePath: rel,
        domain: 'android',
        source,
        ...(mms
          ? {
              messageContext: {
                dateMs: mms.dateMs,
                handle: mms.handle,
                isFromMe: mms.isFromMe,
                messageId: mms.messageId,
                chatId: mms.chatId,
              },
            }
          : {}),
      },
    });
    processed++;

    if (shouldReportScanProgress(processed)) {
      onProgress({
        locationId: location.id,
        phase: 'indexing',
        found,
        processed,
        currentFolder: formatScanFolder(session.extractDir, path.dirname(full)),
      });
    }
  }

  const toRemove: string[] = [];
  index.forEachByLocation(location.id, (photo) => {
    if (!seen.has(photo.id)) toRemove.push(photo.id);
  });
  for (const id of toRemove) index.remove(id);

  await finishLocationScanWithLivePhotoLink(
    location,
    index,
    onProgress,
    {
      found,
      processed,
      currentFolder: formatScanFolder(session.extractDir, session.extractDir),
    },
    options,
  );
}
