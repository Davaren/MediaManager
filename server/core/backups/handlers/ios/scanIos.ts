import * as fs from 'fs';
import * as path from 'path';
import type { ManagedLocation, PhotoRecord, ScanProgress } from '../../../../src/shared/types';
import { photoTimestampsFromStat } from '../../../../../src/shared/photoDate';
import type { PhotoIndex } from '../../../store';
import { getMetadataStore } from '../../../metadata';
import { mediaKind, shouldReportScanProgress, formatBackupScanFolder, finishCancelledScan, createScanYielder } from '../../../scanner';
import type { ScanLocationOptions } from '../../../scanner';
import type { IosKeybagSession } from '../../types';
import { getBackupSession } from '../../session';
import { decryptIosFileToCache } from '../../ios/decrypt';
import { enrichMessageName, loadSmsAttachmentMeta } from '../../ios/smsDb';
import { backupPhotoId } from '../shared/backupPhotoId';
import type { ManifestAdapter, MediaEntry } from '../types';
import { createIosManifestAdapter } from '../../ios/createManifestAdapter';
import { queryMbdbMediaAsync } from '../../ios/mbdb';
import { queryMdbackupMediaAsync } from '../../ios/mdbackup';
import { queryMdinfoMediaAsync } from '../../ios/mdinfo';
import { yieldEventLoop } from '../../../asyncUtils';
import { openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import { queryIosAssetDateMap, queryIosAssetGpsMap, queryIosLivePhotoPairs, matchIndexedPhotoByDcimPath } from '../../ios/photosDb';
import {
  applyLivePhotoPairsByPath,
  buildBackupPathIndex,
  finishLocationScanWithLivePhotoLink,
} from '../../../livePhotoLink';
import { useSqliteCatalog } from '../../../library/storePlan';
import { syncPhotoCatalogWithIosDate, syncPhotoCatalogWithIosGps, syncScannedPhotoToLibrary } from '../../../library/backupCatalogSync';
import { ScanStagingSession } from '../../../library/scanStaging';

function createAdapter(session: IosKeybagSession): ManifestAdapter {
  return createIosManifestAdapter(session);
}

async function loadIosMediaEntries(session: IosKeybagSession, adapter: ManifestAdapter): Promise<MediaEntry[]> {
  await yieldEventLoop();
  if (session.handlerId === 'ios-manifest-mbdb' && session.manifestMbdbPath) {
    return queryMbdbMediaAsync(session.manifestMbdbPath);
  }
  if (session.handlerId === 'ios-manifest-mdbackup') {
    const backupRoot = session.manifestMdbackupRoot ?? session.backupRoot;
    return queryMdbackupMediaAsync(backupRoot);
  }
  if (session.handlerId === 'ios-manifest-mdinfo') {
    const backupRoot = session.manifestMdinfoRoot ?? session.backupRoot;
    return queryMdinfoMediaAsync(backupRoot);
  }
  return adapter.queryMedia();
}

export async function scanIosBackupWithAdapter(
  location: ManagedLocation,
  index: PhotoIndex,
  onProgress: (p: ScanProgress) => void,
  options: ScanLocationOptions = {},
): Promise<void> {
  const session = getBackupSession(location.id) as IosKeybagSession | undefined;
  if (!session) throw new Error('iOS backup session not initialized');
  if (session.encrypted && !session.keybag && session.manifestFormat !== 'mdbackup') {
    throw new Error('Encrypted backup is locked.');
  }

  const adapter = createAdapter(session);
  const maybeYield = createScanYielder();
  try {
    const entries = await loadIosMediaEntries(session, adapter);

    let smsMeta = new Map<string, import('../../ios/smsDb').SmsAttachmentMeta>();
    const smsFile = adapter.findFile('Library/SMS/sms.db', 'HomeDomain');
    if (smsFile) {
      try {
        const smsCache = await decryptIosFileToCache(session, location.id, {
          id: backupPhotoId(session.handlerId, location.id, smsFile.fileID),
          path: adapter.resolveBlobPath(smsFile.fileID) ?? '',
          locationId: location.id,
          name: 'sms.db',
          ext: '.db',
          kind: 'photo',
          size: 0,
          mtimeMs: Date.now(),
          backupRef: {
            fileID: smsFile.fileID,
            relativePath: 'Library/SMS/sms.db',
            domain: 'HomeDomain',
          },
        });
        smsMeta = loadSmsAttachmentMeta(smsCache);
      } catch {
        // sms.db enrichment is optional
      }
    }

    const staging = new ScanStagingSession(location.id);
    let found = 0;
    let processed = 0;

    for (const entry of entries) {
      if (options.shouldCancel?.()) {
        staging.discard();
        finishCancelledScan(location, index, onProgress, {
          found,
          processed,
          currentFolder: formatBackupScanFolder(entry.relativePath),
        });
        return;
      }

      found++;
      await maybeYield();
      const id = backupPhotoId(session.handlerId, location.id, entry.fileID);
      staging.addSeen(id);

      const blobPath = adapter.resolveBlobPath(entry.fileID);
      if (!blobPath) continue;

      let stat: fs.Stats;
      try {
        stat = await fs.promises.stat(blobPath);
      } catch {
        continue;
      }

      const ext = path.extname(entry.relativePath).toLowerCase();
      const sms = smsMeta.get(entry.relativePath);
      const naming = enrichMessageName(entry.relativePath, sms, entry.source);
      const fileSize = entry.mbdbMeta?.size ?? stat.size;
      const fileMtime = entry.mbdbMeta?.mtimeMs ?? stat.mtimeMs;
      const timestamps = photoTimestampsFromStat(stat);
      const mtimeMs = naming.mtimeMs ?? fileMtime;

      const existing = index.get(id);
      if (existing && existing.size === fileSize && existing.mtimeMs === mtimeMs) {
        getMetadataStore().ensureDefaultDateTaken(id, timestamps);
        processed++;
        if (shouldReportScanProgress(processed)) {
          onProgress({
            locationId: location.id,
            phase: 'indexing',
            found,
            processed,
            currentFolder: formatBackupScanFolder(entry.relativePath),
          });
        }
        await maybeYield(processed);
        continue;
      }

      if (existing) index.hashStore.clearHashesForPhoto(id);

      index.upsert({
        id,
        path: blobPath,
        locationId: location.id,
        name: naming.name,
        ext,
        kind: mediaKind(ext),
        size: fileSize,
        mtimeMs,
        birthtimeMs: timestamps.birthtimeMs,
        backupRef: {
          fileID: entry.fileID,
          relativePath: entry.relativePath,
          domain: entry.domain,
          source: entry.source,
          ...(entry.mbdbMeta?.wrappedKey && session.encrypted
            ? {
                protectionClass: entry.mbdbMeta.protectionClass,
                wrappedKeyB64: entry.mbdbMeta.wrappedKey.toString('base64'),
              }
            : {}),
          ...(sms
            ? {
                messageContext: {
                  dateMs: sms.dateMs,
                  handle: sms.handle,
                  isFromMe: sms.isFromMe,
                  messageId: sms.messageId,
                  chatId: sms.chatId,
                  attachmentId: sms.attachmentId,
                },
              }
            : {}),
        },
      }, false, undefined, {
        skipCatalogSync: useSqliteCatalog(),
        deferHashMetaSync: true,
      });
      getMetadataStore().ensureDefaultDateTaken(id, timestamps);
      processed++;

      // The catalog row is synced (with iOS date/message hints) by syncScannedPhotoToLibrary
      // below; skipping the inline sync above avoids rebuilding each entry's FTS row twice.
      if (useSqliteCatalog()) {
        const record = index.get(id);
        if (record) {
          await syncScannedPhotoToLibrary(record, {
            seedEmbedded: false,
            captureHints: { messageDateMs: sms?.dateMs },
          });
        }
      }

      if (shouldReportScanProgress(processed)) {
        onProgress({
          locationId: location.id,
          phase: 'indexing',
          found,
          processed,
          currentFolder: formatBackupScanFolder(entry.relativePath),
        });
      }
      await maybeYield(processed);
    }

    onProgress({
      locationId: location.id,
      phase: 'syncing-catalog',
      found,
      processed,
      currentFolder: 'backup root',
      stepDone: 0,
      stepTotal: 0,
    });
    await staging.finish(index, (stepDone, stepTotal) => {
      onProgress({
        locationId: location.id,
        phase: 'syncing-catalog',
        found,
        processed,
        currentFolder: 'backup root',
        stepDone,
        stepTotal,
      });
    });

    try {
      const photosRef =
        adapter.findFileLike('%PhotoData/Photos.sqlite') ??
        adapter.findFileLike('%Photos.sqlite');
      if (photosRef) {
        const photosCache = await decryptIosFileToCache(session, location.id, {
          id: backupPhotoId(session.handlerId, location.id, photosRef.fileID),
          path: adapter.resolveBlobPath(photosRef.fileID) ?? '',
          locationId: location.id,
          name: 'Photos.sqlite',
          ext: '.sqlite',
          kind: 'photo',
          size: 0,
          mtimeMs: Date.now(),
          backupRef: {
            fileID: photosRef.fileID,
            relativePath: photosRef.relativePath,
            domain: 'CameraRollDomain',
          },
        });
        const db = openReadonlyDatabase(photosCache);
        try {
          applyLivePhotoPairsByPath(location.id, index, queryIosLivePhotoPairs(db));
          const locationRecords: PhotoRecord[] = [];
          index.forEachByLocation(location.id, (photo) => locationRecords.push(photo));
          const pathIndex = buildBackupPathIndex(locationRecords);
          const metadataStore = getMetadataStore();
          let enrichmentCount = 0;
          for (const [relPath, dateMs] of queryIosAssetDateMap(db)) {
            const photoId = matchIndexedPhotoByDcimPath(pathIndex, relPath);
            if (photoId) {
              metadataStore.applyScanDateTaken(photoId, dateMs, { authoritative: true });
              if (useSqliteCatalog()) {
                const record = index.get(photoId);
                if (record) syncPhotoCatalogWithIosDate(record, dateMs);
              }
            }
            enrichmentCount++;
            if (enrichmentCount % 500 === 0) await maybeYield();
          }
          enrichmentCount = 0;
          for (const [relPath, gps] of queryIosAssetGpsMap(db)) {
            const photoId = matchIndexedPhotoByDcimPath(pathIndex, relPath);
            if (photoId && useSqliteCatalog()) {
              const record = index.get(photoId);
              if (record) syncPhotoCatalogWithIosGps(record, gps.latitude, gps.longitude);
            }
            enrichmentCount++;
            if (enrichmentCount % 500 === 0) await maybeYield();
          }
        } finally {
          db.close();
        }
      }
    } catch {
      // Photos.sqlite enrichment is optional
    }

    await finishLocationScanWithLivePhotoLink(
      location,
      index,
      onProgress,
      { found, processed, currentFolder: 'backup root' },
      {
        shouldCancel: options.shouldCancel,
        resolvePath: async (record) => {
          if (!record.backupRef) return record.path;
          try {
            return await decryptIosFileToCache(session, location.id, record);
          } catch {
            return null;
          }
        },
      },
    );
    onProgress({
      locationId: location.id,
      phase: 'flushing',
      found,
      processed,
      currentFolder: 'backup root',
    });
    index.flushPendingHashMetaSync?.();
  } finally {
    adapter.close();
  }
}
