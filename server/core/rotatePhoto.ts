import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { EditorProject, RotateDirection } from '../../src/shared/types';
import { isReadOnlyLocation } from './backups/detect';
import { resolvePhotoDiskPath } from './backups/resolve';
import {
  hasEdits,
  layerFilePath,
  projectDir,
  readProject,
  renderPath,
  saveProject,
  type EditorSavePayload,
} from './edits';
import { isHeicPath } from './heic';
import { deleteHeicCache } from './heic';
import { isTiffPath } from './tiff';
import { deleteThumbnail } from './thumbnails';
import type { MediaManagerDeps } from './services/deps';
import type { ScanService } from './services/ScanService';
import { normalizeAiSettings } from './ai/aiSettingsMigration';
import { refreshFacesForPhoto } from './imageStraighten';
import { createDefaultTrashItem } from './trashFile';

async function rotateImageFile(
  filePath: string,
  direction: RotateDirection,
): Promise<{ buffer: Buffer; width: number; height: number }> {
  const angle = direction === 'cw' ? 90 : -90;
  const { data, info } = await sharp(filePath, { failOn: 'truncated', sequentialRead: true })
    .rotate()
    .rotate(angle)
    .toBuffer({ resolveWithObject: true });
  return { buffer: data, width: info.width, height: info.height };
}

async function writeImageBuffer(buffer: Buffer, outPath: string, ext: string): Promise<void> {
  let pipeline = sharp(buffer);
  switch (ext) {
    case '.jpg':
    case '.jpeg':
      await pipeline.jpeg({ quality: 95, mozjpeg: true }).toFile(outPath);
      break;
    case '.webp':
      await pipeline.webp({ quality: 95 }).toFile(outPath);
      break;
    case '.tif':
    case '.tiff':
      await pipeline.tiff({ quality: 95 }).toFile(outPath);
      break;
    case '.avif':
      await pipeline.avif({ quality: 95 }).toFile(outPath);
      break;
    default:
      await pipeline.png().toFile(outPath);
  }
}

async function overwriteRotatedFile(
  filePath: string,
  direction: RotateDirection,
  trashItem = createDefaultTrashItem(),
): Promise<{ width: number; height: number; size: number; mtimeMs: number }> {
  const ext = path.extname(filePath).toLowerCase();
  const tmp = `${filePath}.rotate-${process.pid}${ext}`;
  const { buffer, width, height } = await rotateImageFile(filePath, direction);
  await writeImageBuffer(buffer, tmp, ext);
  if (fs.existsSync(filePath)) {
    await trashItem(filePath);
  }
  fs.renameSync(tmp, filePath);
  const stat = fs.statSync(filePath);
  return { width, height, size: stat.size, mtimeMs: stat.mtimeMs };
}

async function rotateEditProjectFiles(
  photoId: string,
  direction: RotateDirection,
): Promise<{ width: number; height: number }> {
  const project = readProject(photoId);
  if (!project) throw new Error('Edit project not found');

  const render = renderPath(photoId);
  if (!render) throw new Error('Edit render not found');

  const { buffer: renderBuf, width, height } = await rotateImageFile(render, direction);
  fs.writeFileSync(render, renderBuf);

  const layers: EditorSavePayload['layers'] = [];
  for (const layer of project.layers) {
    const layerPath = layerFilePath(photoId, layer.id);
    const { buffer } = await rotateImageFile(layerPath, direction);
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

async function saveRotatedAsEdit(
  photoId: string,
  sourcePath: string,
  direction: RotateDirection,
): Promise<{ width: number; height: number }> {
  const { buffer, width, height } = await rotateImageFile(sourcePath, direction);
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

export async function rotatePhoto(
  deps: MediaManagerDeps,
  scan: ScanService,
  photoId: string,
  direction: RotateDirection,
): Promise<boolean> {
  const { index, settings, hashStore, emit } = deps;
  const photo = index.get(photoId);
  if (!photo || photo.kind !== 'photo') throw new Error('Photo not found');

  const location = settings.get().locations.find((l) => l.id === photo.locationId);
  const diskPath = await resolvePhotoDiskPath(photo, location);
  const readOnly = location ? isReadOnlyLocation(location.kind) : false;
  const edited = hasEdits(photoId);
  const exoticFormat = isHeicPath(diskPath) || isTiffPath(diskPath, photo.ext);

  let width: number | undefined;
  let height: number | undefined;

  if (edited) {
    ({ width, height } = await rotateEditProjectFiles(photoId, direction));
  } else if (readOnly || exoticFormat) {
    const source = renderPath(photoId) ?? diskPath;
    ({ width, height } = await saveRotatedAsEdit(photoId, source, direction));
  } else {
    const stat = await overwriteRotatedFile(diskPath, direction, deps.trashItem);
    width = stat.width;
    height = stat.height;
    index.upsert({
      ...photo,
      width,
      height,
      size: stat.size,
      mtimeMs: stat.mtimeMs,
    });
  }

  if (width && height && (edited || readOnly || exoticFormat)) {
    index.upsert({ ...index.get(photoId)!, width, height });
  }

  hashStore.clearHashesForPhoto(photoId);
  deleteThumbnail(photoId);
  deleteHeicCache(photoId);

  const updatedPhoto = index.get(photoId);
  if (updatedPhoto) {
    await refreshFacesForPhoto(
      deps,
      updatedPhoto,
      diskPath,
      normalizeAiSettings(settings.get().ai),
    );
  }

  // Re-upsert so changelog/summaries pick up hasEdits, editUpdatedAt, or mtimeMs.
  const finalPhoto = index.get(photoId);
  if (finalPhoto) index.upsert(finalPhoto);

  index.flush();
  scan.refreshPhotosInIndex([photoId]);
  emit('photos:changed', null);
  return true;
}
