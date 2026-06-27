import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { FaceBox, MediaKind } from '../../../src/shared/types';
import {
  avatarCropBoxToPixels,
  defaultAvatarCropBox,
  defaultAvatarCropPixels,
} from '../../../src/shared/avatarCrop';
import { resolveDecodeInput, cleanupDecodeTempPath, type DecodedImage } from './imageDecode';
import { writeVideoPosterTempJpeg } from './videoFrameDecode';
import {
  faceCropPath as artifactFaceCropPath,
  resolvePhotoLocationId,
  unlinkIfExists,
} from '../artifacts/paths';
import { preservePersonAvatarsForFaces } from './personAvatar';
import { decodeSemaphore } from '../semaphore';

const CROP_SIZE = 96;
const PADDING = 0.15;
/** Portrait reference for generation — head and shoulders, not a tight face square. */
export const PORTRAIT_REFERENCE_WIDTH = 1024;
export const PORTRAIT_REFERENCE_HEIGHT = 1024;
export const AVATAR_SIZE = 256;

function portraitCropPixels(box: FaceBox, imgW: number, imgH: number) {
  const crop = defaultAvatarCropPixels(box, imgW, imgH);
  return {
    left: crop.left,
    top: crop.top,
    width: crop.width,
    height: crop.height,
  };
}

export function resolveAvatarCropBox(
  faceBox: FaceBox,
  imgW: number,
  imgH: number,
  cropBox?: FaceBox | null,
): FaceBox {
  return cropBox ?? defaultAvatarCropBox(faceBox, imgW, imgH);
}

export async function resolveFaceAnalysisInput(
  kind: MediaKind,
  sourcePath: string,
  photoId: string,
): Promise<{ input: string; tempPath: string | null }> {
  if (kind === 'video') {
    const tempPath = await writeVideoPosterTempJpeg(sourcePath, photoId);
    return { input: tempPath, tempPath };
  }
  return resolveDecodeInput(sourcePath, photoId);
}

export async function writePersonAvatarCrop(
  destPath: string,
  sourcePath: string,
  faceBox: FaceBox,
  photoId: string,
  cropBox?: FaceBox | null,
  kind: MediaKind = 'photo',
): Promise<boolean> {
  let input = sourcePath;
  let tempPath: string | null = null;

  ({ input, tempPath } = await resolveFaceAnalysisInput(kind, sourcePath, photoId));

  const tmp = `${destPath}.tmp-${process.pid}`;
  try {
    await decodeSemaphore.acquire(async () => {
      const meta = await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .metadata();
      if (!meta.width || !meta.height) throw new Error('Cannot read image dimensions');

      const resolved = resolveAvatarCropBox(faceBox, meta.width, meta.height, cropBox);
      const { left, top, width, height } = avatarCropBoxToPixels(resolved, meta.width, meta.height);

      await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .extract({ left, top, width, height })
        .resize(AVATAR_SIZE, AVATAR_SIZE, { fit: 'cover', position: 'north' })
        .jpeg({ quality: 85 })
        .toFile(tmp);
    });

    fs.renameSync(tmp, destPath);
    return true;
  } catch {
    try {
      fs.unlinkSync(tmp);
    } catch {}
    return false;
  } finally {
    await cleanupDecodeTempPath(tempPath);
  }
}

export function faceCropPath(faceId: string, locationId: string): string {
  return artifactFaceCropPath(faceId, locationId);
}

function resolveFaceCropWritePath(faceId: string, photoId: string, locationId?: string): string {
  const locId = resolvePhotoLocationId(photoId, locationId);
  return artifactFaceCropPath(faceId, locId);
}

function isValidCropFile(filePath: string): boolean {
  try {
    const stat = fs.statSync(filePath);
    return stat.isFile() && stat.size > 64;
  } catch {
    return false;
  }
}

function cropBoxPixels(box: FaceBox, imgW: number, imgH: number) {
  const padX = box.w * PADDING;
  const padY = box.h * PADDING;
  const x = Math.max(0, (box.x - padX) * imgW);
  const y = Math.max(0, (box.y - padY) * imgH);
  const w = Math.min(imgW - x, (box.w + padX * 2) * imgW);
  const h = Math.min(imgH - y, (box.h + padY * 2) * imgH);
  return {
    left: Math.round(x),
    top: Math.round(y),
    width: Math.max(1, Math.round(w)),
    height: Math.max(1, Math.round(h)),
  };
}

export async function getFaceCropFromDecoded(
  faceId: string,
  decoded: DecodedImage,
  box: FaceBox,
  photoId: string,
  locationId?: string,
): Promise<string> {
  const out = resolveFaceCropWritePath(faceId, photoId, locationId);
  if (isValidCropFile(out)) return out;
  if (fs.existsSync(out)) {
    try {
      fs.unlinkSync(out);
    } catch {}
  }

  const { left, top, width, height } = cropBoxPixels(box, decoded.width, decoded.height);

  await decodeSemaphore.acquire(async () => {
    await sharp(decoded.data, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
    })
      .extract({ left, top, width, height })
      .resize(CROP_SIZE, CROP_SIZE, { fit: 'cover' })
      .jpeg({ quality: 85 })
      .toFile(out);
  });

  return out;
}

export async function getFaceReferenceBuffer(
  sourcePath: string,
  box: FaceBox,
  photoId: string,
  kind: MediaKind = 'photo',
): Promise<Buffer | null> {
  let input = sourcePath;
  let tempPath: string | null = null;

  ({ input, tempPath } = await resolveFaceAnalysisInput(kind, sourcePath, photoId));

  try {
    return await decodeSemaphore.acquire(async () => {
      const meta = await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .metadata();
      if (!meta.width || !meta.height) return null;

      const { left, top, width, height } = portraitCropPixels(box, meta.width, meta.height);

      return sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .extract({ left, top, width, height })
        .resize(PORTRAIT_REFERENCE_WIDTH, PORTRAIT_REFERENCE_HEIGHT, {
          fit: 'cover',
          position: 'north',
        })
        .jpeg({ quality: 92 })
        .toBuffer();
    });
  } catch {
    return null;
  } finally {
    await cleanupDecodeTempPath(tempPath);
  }
}

/** Upscale a small avatar/face crop to portrait reference dimensions for generation. */
export async function upscalePortraitReferenceBuffer(sourcePath: string): Promise<Buffer | null> {
  try {
    return await sharp(sourcePath, { failOn: 'none' })
      .resize(PORTRAIT_REFERENCE_WIDTH, PORTRAIT_REFERENCE_HEIGHT, {
        fit: 'cover',
        position: 'centre',
        kernel: sharp.kernel.lanczos3,
      })
      .sharpen({ sigma: 0.6 })
      .jpeg({ quality: 92 })
      .toBuffer();
  } catch {
    return null;
  }
}

export async function getFaceCrop(
  faceId: string,
  sourcePath: string,
  box: FaceBox,
  photoId: string,
  kind: MediaKind = 'photo',
  locationId?: string,
): Promise<string> {
  const out = resolveFaceCropWritePath(faceId, photoId, locationId);
  if (isValidCropFile(out)) return out;
  if (fs.existsSync(out)) {
    try {
      fs.unlinkSync(out);
    } catch {}
  }

  let input = sourcePath;
  let tempPath: string | null = null;

  ({ input, tempPath } = await resolveFaceAnalysisInput(kind, sourcePath, photoId));

  try {
    return await decodeSemaphore.acquire(async () => {
      const meta = await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .metadata();
      if (!meta.width || !meta.height) throw new Error('Cannot read image dimensions');

      const { left, top, width, height } = cropBoxPixels(box, meta.width, meta.height);

      await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .extract({ left, top, width, height })
        .resize(CROP_SIZE, CROP_SIZE, { fit: 'cover' })
        .jpeg({ quality: 85 })
        .toFile(out);

      return out;
    });
  } finally {
    await cleanupDecodeTempPath(tempPath);
  }
}

export function deleteFaceCrop(faceId: string, locationId: string): void {
  preservePersonAvatarsForFaces([faceId]);
  unlinkIfExists(faceCropPath(faceId, locationId));
}

export function deleteFaceCropForPhoto(faceId: string, photoId: string, locationId?: string): void {
  try {
    deleteFaceCrop(faceId, resolvePhotoLocationId(photoId, locationId));
  } catch {
    // photo may already be removed from the catalog during purge
  }
}
