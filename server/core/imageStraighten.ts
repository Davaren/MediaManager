import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import { encodeImageToFile } from './sharpEncode';
import { withPreservedMetadata } from './capture/preserveMetadata';
import type {
  AiSettings,
  EditorProject,
  EditorSavePayload,
  ImageStraightenItem,
  ImageStraightenProgress,
  ImageStraightenResult,
  PhotoRecord,
} from '../../src/shared/types';
import { isReadOnlyLocation } from './backups/detect';
import { resolvePhotoDiskPath } from './backups/resolve';
import { persistPhotoAnalysisFromPath } from './ai/persistPhotoAnalysis';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { getAnalysisStore } from './ai/analysisStore';
import {
  decodeBitmapFile,
  decodeImageForAnalysis,
  decodeImageRaw,
  decodePhotoForFacePipeline,
  type DecodedImage,
} from './ai/imageDecode';
import {
  hasEdits,
  layerFilePath,
  projectDir,
  readProject,
  renderPath,
  resolveEffectivePhotoPath,
  saveProject,
} from './edits';
import { isHeicPath } from './heic';
import { detectUprightRotation } from './imageOrientation';
import { backupPathFor, isRepairableExtension } from './imageRepair';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { applySemaphoreLimits } from './semaphore';
import { isTiffPath } from './tiff';
import { rotateFaceBoxDegrees } from '../../src/faceBoxGeometry';
import { getFaceCropFromDecoded, deleteFaceCropForPhoto } from './ai/faceCrop';
import { rebuildAiSummaryForPhoto } from './ai/aiSummaryCompute';
import type { FaceProviderContext } from './ai/faceProvider';
import { getFacesStore } from './ai/facesStore';
import type { MediaManagerDeps } from './services/deps';
import type { ScanService } from './services/ScanService';
import { runPool } from './workPool';
import { applyPhotoChanges } from './photoChangePipeline';

export interface StraightenSingleOptions {
  /** When false (batch), skip photos with non-destructive edits on disk. */
  allowEdits?: boolean;
  /** When true (batch), re-process photos even when a .bak backup already exists. */
  force?: boolean;
  /**
   * When true (interactive single-photo), allow re-straighten while preserving the
   * original .bak file; only the live file is replaced in place.
   */
  allowReapply?: boolean;
  ai?: AiSettings;
  providerCtx?: FaceProviderContext;
}

type StraightenDiskResult =
  | { ok: true; width: number; height: number; size: number; mtimeMs: number }
  | { ok: false; reason: 'encode_failed' };

export function postFileContentUpdate(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
): void {
  applyPhotoChanges(
    deps,
    [
      {
        photoId: photo.id,
        scope: 'pixels',
        nextRecord: photo,
        diskPath,
        clearHashes: true,
        clearThumbnail: true,
        clearDisplayCache: true,
      },
    ],
    { emit: false, flush: false },
  );
}

async function encodeRotatedToFile(
  input: string,
  ext: string,
  out: string,
  degreesCw: number,
  autoOrient: boolean,
): Promise<void> {
  let pipeline = sharp(input, {
    failOn: 'none',
    sequentialRead: true,
    autoOrient,
  }).rotate(degreesCw);
  pipeline = await withPreservedMetadata(pipeline, input, { orientation: 1 });

  await encodeImageToFile(pipeline, ext, out);
}

async function rotateBitmapFile(
  filePath: string,
  degreesCw: number,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const { data, info } = await sharp(filePath, { failOn: 'truncated', sequentialRead: true })
    .rotate(degreesCw)
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

async function applyStraightenToDisk(
  filePath: string,
  degreesCw: 90 | 180 | 270,
): Promise<StraightenDiskResult> {
  const bak = backupPathFor(filePath);
  const ext = path.extname(filePath).toLowerCase();
  const tmp = `${filePath}.straighten-${process.pid}${ext}`;
  const hasBak = fs.existsSync(bak);
  try {
    await encodeRotatedToFile(filePath, ext, tmp, degreesCw, false);
    if (hasBak) {
      fs.unlinkSync(filePath);
      fs.renameSync(tmp, filePath);
    } else {
      fs.renameSync(filePath, bak);
      fs.renameSync(tmp, filePath);
    }
    const meta = await sharp(filePath, { sequentialRead: true }).metadata();
    const stat = fs.statSync(filePath);
    return {
      ok: true,
      width: meta.width ?? 0,
      height: meta.height ?? 0,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {
      // Ignore cleanup failures while unwinding a failed straighten attempt.
    }
    if (!hasBak && fs.existsSync(bak) && !fs.existsSync(filePath)) {
      try {
        fs.renameSync(bak, filePath);
      } catch {
        // Ignore backup restore failures; caller will report the original encode failure.
      }
    }
    return { ok: false, reason: 'encode_failed' };
  }
}

async function straightenEditProjectFiles(
  photoId: string,
  degreesCw: number,
): Promise<{ width: number; height: number }> {
  const project = readProject(photoId);
  if (!project) throw new Error('Edit project not found');

  const render = renderPath(photoId);
  if (!render) throw new Error('Edit render not found');

  const { buffer: renderBuf, width, height } = await rotateBitmapFile(render, degreesCw);
  fs.writeFileSync(render, renderBuf);

  const layers: EditorSavePayload['layers'] = [];
  for (const layer of project.layers) {
    const layerPath = layerFilePath(photoId, layer.id);
    const { buffer } = await rotateBitmapFile(layerPath, degreesCw);
    fs.writeFileSync(layerPath, buffer);
    layers.push({ id: layer.id, pngBase64: buffer.toString('base64') });
  }

  const updatedProject: EditorProject = {
    ...project,
    width,
    height,
    updatedAt: Date.now(),
  };

  saveProject({
    project: updatedProject,
    layers,
    renderBase64: renderBuf.toString('base64'),
  });

  return { width, height };
}

async function saveStraightenedAsEdit(
  photoId: string,
  sourcePath: string,
  degreesCw: number,
): Promise<{ width: number; height: number }> {
  const { buffer, width, height } = await rotateBitmapFile(sourcePath, degreesCw);
  const dir = projectDir(photoId);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'render.png'), buffer);

  const project: EditorProject = {
    photoId,
    width,
    height,
    layers: [{ id: 'base', name: 'Background', opacity: 1, blendMode: 'normal', visible: true }],
    activeLayerId: 'base',
    updatedAt: Date.now(),
  };
  fs.writeFileSync(path.join(dir, 'project.json'), JSON.stringify(project));
  fs.writeFileSync(layerFilePath(photoId, 'base'), buffer);
  return { width, height };
}

async function decodeForDetection(
  photo: PhotoRecord,
  diskPath: string,
  edited: boolean,
): Promise<DecodedImage | null> {
  if (edited) {
    const render = renderPath(photo.id);
    if (render && fs.existsSync(render)) return decodeBitmapFile(render);
  }
  return decodeImageRaw(diskPath, photo.id);
}

export async function rotateFacesForPhoto(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
  degreesCw: 90 | 180 | 270,
): Promise<void> {
  const facesStore = getFacesStore();
  const existing = facesStore.getByPhoto(photo.id);
  if (existing.length === 0) return;

  const sourcePath = resolveEffectivePhotoPath(photo.id, diskPath);
  const decoded = await decodePhotoForFacePipeline(sourcePath, photo.id);
  if (!decoded) return;

  for (const face of existing) {
    const rotatedBox = rotateFaceBoxDegrees(face.box, degreesCw);
    deleteFaceCropForPhoto(face.id, photo.id, photo.locationId);
    facesStore.updateFace(face.id, { box: rotatedBox });
    await getFaceCropFromDecoded(face.id, decoded, rotatedBox, photo.id, photo.locationId);
  }
  rebuildAiSummaryForPhoto(photo.id);
}

export async function refreshFacesForPhoto(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
  ai: AiSettings,
  providerCtx?: FaceProviderContext,
): Promise<void> {
  const analysisStore = getAnalysisStore();
  const sourcePath = resolveEffectivePhotoPath(photo.id, diskPath);
  const decoded = await decodePhotoForFacePipeline(sourcePath, photo.id);
  if (!decoded) return;

  const existing = analysisStore.get(photo.id);
  await persistPhotoAnalysisFromPath(photo, diskPath, decoded, ai, providerCtx, {
    preservePriorAssignments: true,
    existingCaption: existing?.ollamaCaption,
  });
}

export async function refreshPhotoAfterStraighten(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
  ai: AiSettings,
  providerCtx?: FaceProviderContext,
): Promise<void> {
  await refreshFacesForPhoto(deps, photo, diskPath, ai, providerCtx);
}

async function resolveStraightenDiskPath(
  deps: MediaManagerDeps,
  photoId: string,
): Promise<{ diskPath: string } | { missing: true }> {
  const { index, settings } = deps;
  const photo = index.get(photoId);
  if (!photo || photo.kind !== 'photo') {
    return { missing: true };
  }

  const location = settings.get().locations.find((l) => l.id === photo.locationId);
  try {
    const diskPath = await resolvePhotoDiskPath(photo, location);
    return { diskPath };
  } catch {
    return { missing: true };
  }
}

export async function hasStraightenBackup(
  deps: MediaManagerDeps,
  photoId: string,
): Promise<boolean> {
  const resolved = await resolveStraightenDiskPath(deps, photoId);
  if ('missing' in resolved) return false;
  return fs.existsSync(backupPathFor(resolved.diskPath));
}

export async function restoreStraightenBackup(
  deps: MediaManagerDeps,
  scan: ScanService,
  photoId: string,
): Promise<{ ok: boolean; reason?: string }> {
  const { index, settings } = deps;
  const resolved = await resolveStraightenDiskPath(deps, photoId);
  if ('missing' in resolved) {
    return { ok: false, reason: 'missing' };
  }
  const diskPath = resolved.diskPath;
  const photo = index.get(photoId)!;

  const bak = backupPathFor(diskPath);
  if (!fs.existsSync(bak)) {
    return { ok: false, reason: 'no_backup' };
  }

  try {
    if (fs.existsSync(diskPath)) fs.unlinkSync(diskPath);
    fs.renameSync(bak, diskPath);

    const meta = await sharp(diskPath, { sequentialRead: true }).metadata();
    applyPhotoChanges(
      deps,
      [
        {
          photoId,
          scope: 'geometry',
          nextRecord: {
            ...photo,
            width: meta.width ?? photo.width,
            height: meta.height ?? photo.height,
          },
          diskPath,
          clearHashes: true,
          clearThumbnail: true,
          clearDisplayCache: true,
        },
      ],
      { emit: false, flush: false },
    );

    const ai = normalizeAiSettings(settings.get().ai);
    await refreshFacesForPhoto(deps, index.get(photoId)!, diskPath, ai);

    applyPhotoChanges(
      deps,
      [{ photoId, scope: 'geometry', refreshSummary: true, scheduleReviewRebuild: true }],
      { emit: false, flush: true },
    );
    return { ok: true };
  } catch (err) {
    return { ok: false, reason: String((err as Error)?.message ?? err) };
  }
}

export async function straightenSinglePhoto(
  deps: MediaManagerDeps,
  scan: ScanService,
  photoId: string,
  options: StraightenSingleOptions = {},
): Promise<ImageStraightenItem> {
  const { index, settings, emit } = deps;
  const ai = normalizeAiSettings(options.ai ?? settings.get().ai);
  const force = options.force === true;
  const allowReapply = options.allowReapply === true;
  const photo = index.get(photoId);
  if (!photo || photo.kind !== 'photo') {
    return { id: photoId, name: photoId, status: 'failed', reason: 'missing' };
  }

  const entry: ImageStraightenItem = { id: photo.id, name: photo.name, status: 'skipped' };

  if (!isRepairableExtension(photo.path)) {
    entry.reason = 'unsupported';
    return entry;
  }

  const location = settings.get().locations.find((l) => l.id === photo.locationId);
  if (location && isReadOnlyLocation(location.kind) && !options.allowEdits) {
    entry.reason = 'read_only';
    return entry;
  }

  let diskPath: string;
  try {
    diskPath = await resolvePhotoDiskPath(photo, location);
  } catch {
    entry.status = 'failed';
    entry.reason = 'missing';
    return entry;
  }

  if (!fs.existsSync(diskPath)) {
    entry.status = 'failed';
    entry.reason = 'missing';
    return entry;
  }

  const edited = hasEdits(photoId);
  if (edited && !options.allowEdits) {
    entry.reason = 'has_edits';
    return entry;
  }

  if (fs.existsSync(backupPathFor(diskPath)) && !edited && !force && !allowReapply) {
    entry.reason = 'backup_exists';
    return entry;
  }

  const decoded = await decodeForDetection(photo, diskPath, edited);
  if (!decoded) {
    entry.status = 'failed';
    entry.reason = 'decode_failed';
    return entry;
  }

  const displayDecoded = edited ? null : await decodeImageForAnalysis(diskPath, photo.id);

  let orientation;
  try {
    orientation = await detectUprightRotation(decoded, ai, { displayDecoded });
  } catch {
    entry.status = 'failed';
    entry.reason = 'detection_failed';
    return entry;
  }

  if (orientation.action === 'skip') {
    entry.reason = orientation.reason;
    return entry;
  }

  const { degreesCw, method, confidence } = orientation;
  const readOnly = location ? isReadOnlyLocation(location.kind) : false;
  const exoticFormat = isHeicPath(diskPath) || isTiffPath(diskPath, photo.ext);

  try {
    let width: number | undefined;
    let height: number | undefined;

    if (edited) {
      ({ width, height } = await straightenEditProjectFiles(photoId, degreesCw));
    } else if (readOnly || exoticFormat) {
      const source = renderPath(photoId) ?? diskPath;
      ({ width, height } = await saveStraightenedAsEdit(photoId, source, degreesCw));
    } else {
      const diskResult = await applyStraightenToDisk(diskPath, degreesCw);
      if (!diskResult.ok) {
        entry.status = 'failed';
        entry.reason = diskResult.reason;
        return entry;
      }
      width = diskResult.width;
      height = diskResult.height;
      applyPhotoChanges(
        deps,
        [
          {
            photoId,
            scope: 'geometry',
            nextRecord: { ...photo, width, height, size: diskResult.size, mtimeMs: diskResult.mtimeMs },
            diskPath,
            clearHashes: true,
            clearThumbnail: true,
            clearDisplayCache: true,
          },
        ],
        { emit: false, flush: false },
      );
    }

    if (width && height && (edited || readOnly || exoticFormat)) {
      applyPhotoChanges(
        deps,
        [
          {
            photoId,
            scope: edited ? 'geometry' : 'edit-overlay',
            nextRecord: { ...index.get(photoId)!, width, height },
            clearThumbnail: edited,
            clearDisplayCache: edited,
            clearHashes: edited,
          },
        ],
        { emit: false, flush: false },
      );
      if (edited) {
        // Edited renders change geometry without touching the source file bytes.
      }
    }

    entry.status = 'straightened';
    entry.degreesCw = degreesCw;
    entry.method = method;
    entry.confidence = confidence;

    try {
      await refreshPhotoAfterStraighten(
        deps,
        index.get(photoId) ?? photo,
        diskPath,
        ai,
        options.providerCtx,
      );
    } catch (err) {
      entry.warning = String((err as Error)?.message ?? err);
    }

    applyPhotoChanges(
      deps,
      [
        {
          photoId,
          scope: 'geometry',
          refreshSummary: true,
          scheduleReviewRebuild: true,
        },
      ],
      { emit: false, flush: true },
    );
    emit('ai:progress', { phase: 'photo-done', done: 1, total: 1, photoId });

    return entry;
  } catch (err) {
    entry.status = 'failed';
    entry.reason = String((err as Error)?.message ?? err);
    return entry;
  }
}

export async function scanAndStraightenImages(
  items: { id: string; name: string; path: string }[],
  deps: MediaManagerDeps,
  scan: ScanService,
  onProgress: (p: ImageStraightenProgress) => void,
  isCancelled: () => boolean,
  options: StraightenSingleOptions = {},
): Promise<ImageStraightenResult> {
  const limits = getPerformanceLimits();
  applySemaphoreLimits(limits);

  const result: ImageStraightenResult = {
    scanned: 0,
    straightened: 0,
    skipped: 0,
    failed: 0,
    items: [],
  };
  const total = items.length;

  onProgress({
    phase: 'detecting',
    done: 0,
    total,
    label: 'Straightening photos',
  });

  const processItem = async (item: {
    id: string;
    name: string;
    path: string;
  }): Promise<ImageStraightenItem> => {
    try {
      return await straightenSinglePhoto(deps, scan, item.id, {
        ...options,
        allowEdits: false,
      });
    } catch (err) {
      return {
        id: item.id,
        name: item.name,
        status: 'failed',
        reason: String((err as Error)?.message ?? err) || 'detection_failed',
      };
    }
  };

  const processed = await runPool(
    items,
    limits.repairConcurrency,
    async (item) => processItem(item),
    {
      isCancelled,
      onItemDone: (done, poolTotal) => {
        onProgress({
          phase: 'straightening',
          done,
          total: poolTotal,
          label: 'Straightening photos',
        });
      },
    },
  );

  for (let i = 0; i < items.length; i++) {
    const item = items[i]!;
    const entry = processed[i];
    if (!entry) {
      if (isCancelled()) {
        result.scanned++;
        result.skipped++;
        result.items.push({
          id: item.id,
          name: item.name,
          status: 'skipped',
          reason: 'cancelled',
        });
      }
      continue;
    }

    result.scanned++;
    if (entry.status === 'straightened') result.straightened++;
    else if (entry.status === 'failed') result.failed++;
    else result.skipped++;
    result.items.push(entry);
  }

  onProgress({ phase: 'done', done: total, total, label: 'Done' });
  return result;
}
