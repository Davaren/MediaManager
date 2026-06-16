import * as fs from 'fs';
import * as path from 'path';
import type {
  ManagedLocation,
  PersonDetail,
  PersonExportResult,
  PhotoAnalysisDetail,
  PhotoMetadata,
  PhotoRecord,
} from '../../../src/shared/types';
import { uniqueDirPath } from '../backups/export/sanitize';
import {
  copyVideoOriginal,
  isBrowserPlayableVideo,
  prepareDisplayImage,
  prepareThumbImage,
} from './copyPhotoForExport';
import {
  buildPhotoExportEntry,
  formatExportCss,
  formatExportReadme,
  formatPersonIndex,
  formatPhotoDetail,
  type PhotoExportEntry,
} from './html';

export interface PersonExportDeps {
  getPersonDetail: (personId: string) => PersonDetail;
  getPhoto: (photoId: string) => PhotoRecord | undefined;
  getPhotoAnalysis: (photoId: string) => PhotoAnalysisDetail | null;
  getMetadata: (photoId: string) => PhotoMetadata | null;
  getLocation: (locationId: string) => ManagedLocation | undefined;
}

export async function exportPersonToFolder(
  personId: string,
  destDir: string,
  deps: PersonExportDeps,
): Promise<PersonExportResult> {
  const detail = deps.getPersonDetail(personId);
  const { person, photoIds } = detail;
  const exportedAt = new Date();
  const rootDir = uniqueDirPath(destDir, person.name);

  const photosDir = path.join(rootDir, 'photos');
  const mediaDir = path.join(rootDir, 'media');
  const thumbsDir = path.join(rootDir, 'thumbs');
  const assetsDir = path.join(rootDir, 'assets');

  fs.mkdirSync(photosDir, { recursive: true });
  fs.mkdirSync(mediaDir, { recursive: true });
  fs.mkdirSync(thumbsDir, { recursive: true });
  fs.mkdirSync(assetsDir, { recursive: true });

  const total = photoIds.length;
  const entries: PhotoExportEntry[] = [];
  const errors: PersonExportResult['errors'] = [];
  let saved = 0;
  let failed = 0;

  for (let i = 0; i < photoIds.length; i++) {
    const photoId = photoIds[i];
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

    const hasVideo =
      photo.kind === 'video' && isBrowserPlayableVideo(photo.ext);
    const entry = buildPhotoExportEntry(
      i,
      total,
      photo,
      metadata,
      analysis,
      faces,
      people,
      personId,
      { hasVideo },
    );

    try {
      const displayPath = path.join(rootDir, entry.displayRelPath);
      const thumbPath = path.join(rootDir, entry.thumbRelPath);

      await prepareDisplayImage(photo, location, displayPath);
      await prepareThumbImage(photo, location, thumbPath);

      if (hasVideo && entry.videoRelPath) {
        const videoPath = path.join(rootDir, entry.videoRelPath);
        await copyVideoOriginal(photo, location, videoPath);
      }

      entries.push(entry);
      const detailHtml = formatPhotoDetail(person, entry, entries, entries.length - 1);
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

  fs.writeFileSync(path.join(assetsDir, 'style.css'), formatExportCss(), 'utf8');
  fs.writeFileSync(
    path.join(rootDir, 'index.html'),
    formatPersonIndex(person, entries, exportedAt),
    'utf8',
  );
  fs.writeFileSync(
    path.join(rootDir, 'README.txt'),
    formatExportReadme(person, entries, exportedAt, failed),
    'utf8',
  );

  return {
    rootDir,
    personName: person.name,
    photos: { saved, failed },
    errors,
  };
}
