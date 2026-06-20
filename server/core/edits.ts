import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type {
  EditorLoadResult,
  EditorProject,
  EditorSavePayload,
  ExportOptions,
  ExportResult,
  LayerMeta,
} from '../../src/shared/types';
import { heicToTempJpeg, isHeicPath } from './heic';
import { bmpToTempPng, isBmpPath } from './bmp';
import { getUserDataDir } from './paths';
import type { TrashItemFn } from './services/types';
import { createDefaultTrashItem } from './trashFile';

function editsRoot(): string {
  const root = path.join(getUserDataDir(), 'edits');
  fs.mkdirSync(root, { recursive: true });
  return root;
}

let editedPhotoIdsCache: Set<string> | null = null;

export function invalidateEditedPhotoIdsCache(): void {
  editedPhotoIdsCache = null;
}

export function projectDir(photoId: string): string {
  return path.join(editsRoot(), photoId);
}

export function renderPath(photoId: string): string | null {
  const p = path.join(projectDir(photoId), 'render.png');
  return fs.existsSync(p) ? p : null;
}

/** Display / face-pipeline source: edited render when present, otherwise disk file. */
export function resolveEffectivePhotoPath(photoId: string, diskPath: string): string {
  return renderPath(photoId) ?? diskPath;
}

export function hasEdits(photoId: string): boolean {
  return fs.existsSync(path.join(projectDir(photoId), 'project.json'));
}

export function getEditUpdatedAt(photoId: string): number | undefined {
  return readProject(photoId)?.updatedAt;
}

export function layerFilePath(photoId: string, layerId: string): string {
  return path.join(projectDir(photoId), `layer-${layerId}.png`);
}

export function readProject(photoId: string): EditorProject | null {
  const file = path.join(projectDir(photoId), 'project.json');
  if (!fs.existsSync(file)) return null;
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as EditorProject;
  } catch {
    return null;
  }
}

export function loadProject(photoId: string): EditorLoadResult | null {
  const project = readProject(photoId);
  if (!project) return null;

  const layers = project.layers.map((layer) => {
    const file = layerFilePath(photoId, layer.id);
    if (!fs.existsSync(file)) {
      throw new Error(`Missing layer file for ${layer.id}`);
    }
    const buf = fs.readFileSync(file);
    return { id: layer.id, pngBase64: buf.toString('base64') };
  });

  return { project, layers };
}

export function saveProject(payload: EditorSavePayload): void {
  const dir = projectDir(payload.project.photoId);
  fs.mkdirSync(dir, { recursive: true });

  for (const layer of payload.layers) {
    const buf = Buffer.from(layer.pngBase64, 'base64');
    fs.writeFileSync(layerFilePath(payload.project.photoId, layer.id), buf);
  }

  // Remove stale layer files
  const keep = new Set(payload.layers.map((l) => l.id));
  for (const file of fs.readdirSync(dir)) {
    const m = /^layer-(.+)\.png$/.exec(file);
    if (m && !keep.has(m[1])) {
      try {
        fs.unlinkSync(path.join(dir, file));
      } catch {}
    }
  }

  const renderBuf = Buffer.from(payload.renderBase64, 'base64');
  fs.writeFileSync(path.join(dir, 'render.png'), renderBuf);

  const project: EditorProject = { ...payload.project, updatedAt: Date.now() };
  const tmp = path.join(dir, 'project.json.tmp');
  fs.writeFileSync(tmp, JSON.stringify(project));
  fs.renameSync(tmp, path.join(dir, 'project.json'));
  invalidateEditedPhotoIdsCache();
}

export function revertProject(photoId: string): void {
  const dir = projectDir(photoId);
  if (!fs.existsSync(dir)) return;
  fs.rmSync(dir, { recursive: true, force: true });
  invalidateEditedPhotoIdsCache();
}

/** Moves edit project storage when a photo id changes after a file move. */
export function rekeyEdits(oldId: string, newId: string): void {
  const oldDir = projectDir(oldId);
  if (!fs.existsSync(oldDir)) return;
  const newDir = projectDir(newId);
  if (fs.existsSync(newDir)) {
    fs.rmSync(newDir, { recursive: true, force: true });
  }
  fs.renameSync(oldDir, newDir);
  const projectFile = path.join(newDir, 'project.json');
  if (!fs.existsSync(projectFile)) return;
  try {
    const project = JSON.parse(fs.readFileSync(projectFile, 'utf8')) as EditorProject;
    project.photoId = newId;
    fs.writeFileSync(projectFile, JSON.stringify(project));
  } catch {}
  invalidateEditedPhotoIdsCache();
}

export async function loadBaseImage(sourcePath: string): Promise<Buffer> {
  let input = sourcePath;
  let tmp: string | null = null;
  if (isHeicPath(sourcePath)) {
    tmp = await heicToTempJpeg(sourcePath);
    input = tmp;
  } else if (isBmpPath(sourcePath)) {
    tmp = await bmpToTempPng(sourcePath, `edit-${path.basename(sourcePath)}`);
    input = tmp;
  }
  try {
    return await sharp(input, { failOn: 'truncated' }).rotate().png().toBuffer();
  } finally {
    if (tmp) {
      try {
        fs.unlinkSync(tmp);
      } catch {}
    }
  }
}

export async function exportImage(
  sourcePath: string,
  options: ExportOptions,
  deps: { trashItem?: TrashItemFn } = {},
): Promise<ExportResult> {
  const trashItem = deps.trashItem ?? createDefaultTrashItem();
  const input = Buffer.from(options.imageBase64, 'base64');
  let pipeline = sharp(input).resize(options.width, options.height, { fit: 'fill' });

  const ext = path.extname(sourcePath);
  const dir = path.dirname(sourcePath);
  const base = path.basename(sourcePath, ext);

  let outPath: string;
  if (options.mode === 'overwrite') {
    outPath = sourcePath;
  } else {
    const suffix = `-edited.${options.format}`;
    outPath = path.join(dir, `${base}${suffix}`);
    let n = 2;
    while (fs.existsSync(outPath)) {
      outPath = path.join(dir, `${base}-edited (${n}).${options.format}`);
      n++;
    }
  }

  const tmp = `${outPath}.tmp-${process.pid}`;
  switch (options.format) {
    case 'jpg':
      await pipeline.jpeg({ quality: options.quality }).toFile(tmp);
      break;
    case 'webp':
      await pipeline.webp({ quality: options.quality }).toFile(tmp);
      break;
    default:
      await pipeline.png().toFile(tmp);
  }

  if (options.mode === 'overwrite' && fs.existsSync(sourcePath)) {
    await trashItem(sourcePath);
  }
  fs.renameSync(tmp, outPath);

  return { path: outPath, photoId: options.photoId, mode: options.mode };
}

export function listEditedPhotoIds(): Set<string> {
  if (editedPhotoIdsCache) return editedPhotoIdsCache;
  const root = editsRoot();
  const ids = new Set<string>();
  if (!fs.existsSync(root)) {
    editedPhotoIdsCache = ids;
    return ids;
  }
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (entry.isDirectory() && hasEdits(entry.name)) ids.add(entry.name);
  }
  editedPhotoIdsCache = ids;
  return ids;
}

export function defaultLayerMeta(id: string, name: string): LayerMeta {
  return { id, name, opacity: 1, blendMode: 'normal', visible: true };
}
