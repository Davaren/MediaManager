import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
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
import { deleteHeicCache } from './heic';
import { isHeicPath } from './heic';
import { detectUprightRotation } from './imageOrientation';
import { backupPathFor, isRepairableExtension } from './imageRepair';
import { getPerformanceLimits } from './ai/hardwareProfile';
import { applySemaphoreLimits } from './semaphore';
import { isTiffPath } from './tiff';
import { deleteThumbnail } from './thumbnails';
import { rotateFaceBoxDegrees } from '../../src/faceBoxGeometry';
import { getFaceCropFromDecoded, deleteFaceCrop } from './ai/faceCrop';
import { rebuildAiSummaryForPhoto } from './ai/aiSummaryCompute';
import type { FaceProviderContext } from './ai/faceProvider';
import { getFacesStore } from './ai/facesStore';
import type { MediaManagerDeps } from './services/deps';
import type { ScanService } from './services/ScanService';
import { runPool } from './workPool';

export interface StraightenSingleOptions {
  /** When false (batch), skip photos with non-destructive edits on disk. */
  allowEdits?: boolean;
  force?: boolean;
  ai?: AiSettings;
  providerCtx?: FaceProviderContext;
}

export function postFileContentUpdate(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
): void {
  const { index, hashStore } = deps;
  try {
    const stat = fs.statSync(diskPath);
    index.upsert({ ...photo, size: stat.size, mtimeMs: stat.mtimeMs });
    hashStore.clearHashesForPhoto(photo.id);
    deleteThumbnail(photo.id);
    deleteHeicCache(photo.id);
  } catch {
    // best-effort
  }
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
  })
    .rotate(degreesCw)
    .withMetadata({ orientation: 1 });

  switch (ext) {
    case '.jpg':
    case '.jpeg':
      await pipeline.jpeg({ quality: 95, mozjpeg: true }).toFile(out);
      break;
    case '.webp':
      await pipeline.webp({ quality: 95 }).toFile(out);
      break;
    case '.tif':
    case '.tiff':
      await pipeline.tiff({ quality: 95 }).toFile(out);
      break;
    case '.avif':
      await pipeline.avif({ quality: 95 }).toFile(out);
      break;
    default:
      await pipeline.png().toFile(out);
  }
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
): Promise<{ width: number; height: number; size: number; mtimeMs: number } | null> {
  const bak = backupPathFor(filePath);
  if (fs.existsSync(bak)) return null;

  const ext = path.extname(filePath).toLowerCase();
  const tmp = `${filePath}.straighten-${process.pid}${ext}`;
  try {
    await encodeRotatedToFile(filePath, ext, tmp, degreesCw, false);
    fs.renameSync(filePath, bak);
    fs.renameSync(tmp, filePath);
    const meta = await sharp(filePath, { sequentialRead: true }).metadata();
    const stat = fs.statSync(filePath);
    return {
      width: meta.width ?? 0,
      height: meta.height ?? 0,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    };
  } catch {
    try {
      if (fs.existsSync(tmp)) fs.unlinkSync(tmp);
    } catch {}
    if (fs.existsSync(bak) && !fs.existsSync(filePath)) {
      try {
        fs.renameSync(bak, filePath);
      } catch {}
    }
    return null;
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
    deleteFaceCrop(face.id);
    facesStore.updateFace(face.id, { box: rotatedBox });
    await getFaceCropFromDecoded(face.id, decoded, rotatedBox);
  }
  rebuildAiSummaryForPhoto(photo.id);
}

export async function refreshFacesForPhoto(
  deps: MediaManagerDeps,
  photo: PhotoRecord,
  diskPath: string,
  ai: AiSettings,
  providerCtx?: import('./ai/faceProvider').FaceProviderContext,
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
  degreesCw: 90 | 180 | 270,
): Promise<void> {
  await rotateFacesForPhoto(deps, photo, diskPath, degreesCw);
}

export async function straightenSinglePhoto(
  deps: MediaManagerDeps,
  scan: ScanService,
  photoId: string,
  options: StraightenSingleOptions = {},
): Promise<ImageStraightenItem> {
  const { index, settings, emit } = deps;
  const ai = normalizeAiSettings(options.ai ?? settings.get().ai);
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

  if (fs.existsSync(backupPathFor(diskPath)) && !edited) {
    entry.reason = 'backup_exists';
    return entry;
  }

  const decoded = await decodeForDetection(photo, diskPath, edited);
  if (!decoded) {
    entry.status = 'failed';
    entry.reason = 'decode_failed';
    return entry;
  }

  const orientation = await detectUprightRotation(decoded, ai);
  if (orientation.action === 'skip') {
    entry.reason = orientation.reason;
    return entry;
  }

  const { degreesCw, method } = orientation;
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
      const stat = await applyStraightenToDisk(diskPath, degreesCw);
      if (!stat) {
        entry.reason = 'backup_exists';
        return entry;
      }
      width = stat.width;
      height = stat.height;
      index.upsert({
        ...photo,
        width,
        height,
        size: stat.size,
        mtimeMs: stat.mtimeMs,
      });
      postFileContentUpdate(deps, index.get(photoId)!, diskPath);
    }

    if (width && height && (edited || readOnly || exoticFormat)) {
      index.upsert({ ...index.get(photoId)!, width, height });
      if (edited) {
        deleteThumbnail(photoId);
        deleteHeicCache(photoId);
        deps.hashStore.clearHashesForPhoto(photoId);
      }
    }

    await refreshPhotoAfterStraighten(deps, index.get(photoId) ?? photo, diskPath, degreesCw);

    index.flush();
    scan.refreshPhotosInIndex([photoId]);
    emit('ai:progress', { phase: 'photo-done', done: 1, total: 1, photoId });

    entry.status = 'straightened';
    entry.degreesCw = degreesCw;
    entry.method = method;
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
    return straightenSinglePhoto(deps, scan, item.id, {
      ...options,
      allowEdits: false,
    });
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

  for (const entry of processed) {
    result.scanned++;
    if (entry.status === 'straightened') result.straightened++;
    else if (entry.status === 'failed') result.failed++;
    else result.skipped++;
    result.items.push(entry);
    onProgress({
      phase: 'straightening',
      done: result.scanned,
      total,
      label: 'Straightening photos',
      photoId: entry.id,
    });
  }

  onProgress({ phase: 'done', done: total, total, label: 'Done' });
  return result;
}
