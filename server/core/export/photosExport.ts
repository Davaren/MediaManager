import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PhotosExportResult,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoRecord,
} from '../../../src/shared/types';
import { uniqueDirPath } from '../backups/export/sanitize';
import { copyAppleBundleToDir } from '../appleMediaBundle';
import { resolvePhotoDiskPath } from '../backups/resolve';
import type { PhotoIndex } from '../store';
import {
  copyVideoOriginal,
  isBrowserPlayableVideo,
  prepareDisplayImage,
  prepareThumbImage,
} from './copyPhotoForExport';
import {
  buildPhotoExportEntry,
  formatCollectionIndex,
  formatCollectionReadme,
  formatExportCss,
  formatPhotoDetail,
  type PhotoExportEntry,
} from './html';

export interface PhotosExportDeps {
  getPhoto: (photoId: string) => PhotoRecord | undefined;
  getPhotoAnalysis: (photoId: string) => PhotoAnalysisDetail | null;
  getMetadata: (photoId: string) => PhotoMetadata | null;
  getLocation: (locationId: string) => ManagedLocation | undefined;
}

export interface ExportPhotosOptions {
  photoIds: string[];
  destDir: string;
  collectionTitle: string;
  highlightPersonId?: string;
  preserveAppleOriginalsOnExport?: boolean;
}

export async function exportPhotosToFolder(
  options: ExportPhotosOptions,
  deps: PhotosExportDeps,
): Promise<PhotosExportResult> {
  const { photoIds, destDir, collectionTitle, highlightPersonId = '', preserveAppleOriginalsOnExport = true } = options;
  const uniqueIds = [...new Set(photoIds)];
  const exportedAt = new Date();
  const rootDir = uniqueDirPath(destDir, collectionTitle);

  const photosDir = path.join(rootDir, 'photos');
  fs.mkdirSync(photosDir, { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'media'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'thumbs'), { recursive: true });
  fs.mkdirSync(path.join(rootDir, 'assets'), { recursive: true });

  const total = uniqueIds.length;
  const entries: PhotoExportEntry[] = [];
  const errors: PhotosExportResult['errors'] = [];
  let saved = 0;
  let failed = 0;

  for (let i = 0; i < uniqueIds.length; i++) {
    const photoId = uniqueIds[i]!;
    const photo = deps.getPhoto(photoId);
    if (!photo) {
      failed++;
      errors.push({ photoId, detail: 'Photo not found in index.' });
      continue;
    }

    const location = deps.getLocation(photo.locationId);
    const analysisDetail = deps.getPhotoAnalysis(photoId);
    const metadata = deps.getMetadata(photoId);
    const analysis = analysisDetail?.analysis ?? null;
    const faces = analysisDetail?.faces ?? [];
    const people = analysisDetail?.people ?? [];

    const companion = photo.livePhotoCompanionId ? deps.getPhoto(photo.livePhotoCompanionId) : undefined;
    const hasLiveMotion = !!(photo.isLivePhoto && companion);
    const hasVideo =
      (photo.kind === 'video' && isBrowserPlayableVideo(photo.ext)) || hasLiveMotion;
    const entry = buildPhotoExportEntry(
      i,
      total,
      photo,
      metadata,
      analysis,
      faces,
      people,
      highlightPersonId,
      { hasVideo },
    );

    try {
      const displayPath = path.join(rootDir, entry.displayRelPath);
      const thumbPath = path.join(rootDir, entry.thumbRelPath);

      await prepareDisplayImage(photo, location, displayPath);
      await prepareThumbImage(photo, location, thumbPath);

      if (hasLiveMotion && companion && entry.videoRelPath) {
        const videoPath = path.join(rootDir, entry.videoRelPath);
        await copyVideoOriginal(companion, deps.getLocation(companion.locationId), videoPath);
      } else if (hasVideo && entry.videoRelPath) {
        const videoPath = path.join(rootDir, entry.videoRelPath);
        await copyVideoOriginal(photo, location, videoPath);
      }

      if (preserveAppleOriginalsOnExport && (photo.isLivePhoto || photo.livePhotoCompanionId)) {
        const originalsDir = path.join(rootDir, 'originals', entry.detailFileName.replace(/\.html$/i, ''));
        fs.mkdirSync(originalsDir, { recursive: true });
        const indexAdapter = { get: (id: string) => deps.getPhoto(id) } as PhotoIndex;
        await copyAppleBundleToDir(photo, indexAdapter, originalsDir, {
          resolvePath: async (record) => {
            const loc = deps.getLocation(record.locationId);
            if (!loc) throw new Error('Location not found.');
            return resolvePhotoDiskPath(record, loc);
          },
          copyFile: async (from, to) => {
            await fs.promises.mkdir(path.dirname(to), { recursive: true });
            await fs.promises.copyFile(from, to);
          },
        });
      }

      entries.push(entry);
      const detailHtml = formatPhotoDetail(collectionTitle, entry, entries, entries.length - 1);
      fs.writeFileSync(path.join(photosDir, entry.detailFileName), detailHtml, 'utf8');
      saved++;
    } catch (err) {
      failed++;
      errors.push({
        photoId,
        detail: err instanceof Error ? err.message : String(err),
      });
    }
  }

  fs.writeFileSync(path.join(rootDir, 'assets', 'style.css'), formatExportCss(), 'utf8');
  fs.writeFileSync(
    path.join(rootDir, 'index.html'),
    formatCollectionIndex(collectionTitle, entries, exportedAt),
    'utf8',
  );
  fs.writeFileSync(
    path.join(rootDir, 'README.txt'),
    formatCollectionReadme(collectionTitle, entries, exportedAt, failed),
    'utf8',
  );

  return {
    rootDir,
    collectionTitle,
    photos: { saved, failed },
    errors,
  };
}
