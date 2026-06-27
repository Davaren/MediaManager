import { backupPhotoId as sharedBackupPhotoId } from '../handlers/shared/backupPhotoId';
import * as fs from 'fs';
import * as path from 'path';
import * as tar from 'tar';
import { Readable } from 'stream';
import type { ManagedLocation, ScanProgress } from '../../../../src/shared/types';
import { photoTimestampsFromStat } from '../../../../src/shared/photoDate';
import type { PhotoIndex } from '../../store';
import { getMetadataStore } from '../../metadata';
import { mediaKind, shouldReportScanProgress, formatScanFolder, finishCancelledScan, createScanYielder } from '../../scanner';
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
import { findAndroidPhoneDb, androidPhoneDbDir } from './findPhoneDb';
import { ScanStagingSession } from '../../library/scanStaging';

export { findAndroidPhoneDb, androidPhoneDbDir } from './findPhoneDb';

export function backupPhotoId(locationId: string, relativePath: string): string {
  return sharedBackupPhotoId('android-ab', locationId, relativePath);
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
    abVersion: header.version,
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
  const smsDbPath = findAndroidPhoneDb(session.extractDir, 'sms', session.abVersion);
  if (smsDbPath) {
    try {
      mmsMeta = loadAndroidMmsAttachmentMeta(smsDbPath);
    } catch {
      // optional enrichment
    }
  }

  const staging = new ScanStagingSession(location.id);
  let found = 0;
  let processed = 0;
  const maybeYield = createScanYielder();

  for await (const { full, rel } of walkMedia(session.extractDir, session.extractDir)) {
    if (options.shouldCancel?.()) {
      staging.discard();
      finishCancelledScan(location, index, onProgress, {
        found,
        processed,
        currentFolder: formatScanFolder(session.extractDir, path.dirname(full)),
      });
      return;
    }

    found++;
    await maybeYield();
    const id = backupPhotoId(location.id, rel);
    staging.addSeen(id);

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
    if (existing && existing.size === stat.size && existing.mtimeMs === mtime) {
      getMetadataStore().ensureDefaultDateTaken(id, timestamps);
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
      await maybeYield(processed);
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
    }, false, undefined, { deferHashMetaSync: true });
    getMetadataStore().ensureDefaultDateTaken(id, timestamps);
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
    await maybeYield(processed);
  }

  onProgress({
    locationId: location.id,
    phase: 'syncing-catalog',
    found,
    processed,
    currentFolder: formatScanFolder(session.extractDir, session.extractDir),
    stepDone: 0,
    stepTotal: 0,
  });
  await staging.finish(index, (stepDone, stepTotal) => {
    onProgress({
      locationId: location.id,
      phase: 'syncing-catalog',
      found,
      processed,
      currentFolder: formatScanFolder(session.extractDir, session.extractDir),
      stepDone,
      stepTotal,
    });
  });

  const scanSnapshot = {
    found,
    processed,
    currentFolder: formatScanFolder(session.extractDir, session.extractDir),
  };

  await finishLocationScanWithLivePhotoLink(
    location,
    index,
    onProgress,
    scanSnapshot,
    options,
  );
  onProgress({
    locationId: location.id,
    phase: 'flushing',
    ...scanSnapshot,
  });
  index.flushPendingHashMetaSync?.();
}
