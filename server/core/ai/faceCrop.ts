import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { FaceBox } from '../../../src/shared/types';
import { resolveDecodeInput, cleanupDecodeTempPath, type DecodedImage } from './imageDecode';
import { getUserDataDir } from '../paths';
import { preservePersonAvatarsForFaces } from './personAvatar';
import { decodeSemaphore } from '../semaphore';

const CROP_SIZE = 96;
const PADDING = 0.15;
/** Portrait reference for generation — head and shoulders, not a tight face square. */
export const PORTRAIT_REFERENCE_WIDTH = 1024;
export const PORTRAIT_REFERENCE_HEIGHT = 1024;

function portraitCropPixels(box: FaceBox, imgW: number, imgH: number) {
  const faceW = box.w * imgW;
  const faceH = box.h * imgH;
  const faceCx = (box.x + box.w / 2) * imgW;
  const faceCy = (box.y + box.h / 2) * imgH;

  let cropW = faceW * 2.4;
  let cropH = faceH * 3.6;

  const targetAspect = PORTRAIT_REFERENCE_WIDTH / PORTRAIT_REFERENCE_HEIGHT;
  if (cropW / cropH > targetAspect) {
    cropH = cropW / targetAspect;
  } else {
    cropW = cropH * targetAspect;
  }

  const centerY = faceCy + faceH * 0.1;
  let left = faceCx - cropW / 2;
  let top = centerY - cropH * 0.34;

  if (left < 0) left = 0;
  if (top < 0) top = 0;
  if (left + cropW > imgW) left = Math.max(0, imgW - cropW);
  if (top + cropH > imgH) top = Math.max(0, imgH - cropH);

  cropW = Math.min(cropW, imgW - left);
  cropH = Math.min(cropH, imgH - top);

  return {
    left: Math.round(left),
    top: Math.round(top),
    width: Math.max(1, Math.round(cropW)),
    height: Math.max(1, Math.round(cropH)),
  };
}

function getCropDir(): string {
  const dir = path.join(getUserDataDir(), 'face-crops');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function faceCropPath(faceId: string): string {
  return path.join(getCropDir(), `${faceId}.jpg`);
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
): Promise<string> {
  const out = faceCropPath(faceId);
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
): Promise<Buffer | null> {
  let input = sourcePath;
  let tempPath: string | null = null;

  ({ input, tempPath } = await resolveDecodeInput(sourcePath, photoId));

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
): Promise<string> {
  const out = faceCropPath(faceId);
  if (isValidCropFile(out)) return out;
  if (fs.existsSync(out)) {
    try {
      fs.unlinkSync(out);
    } catch {}
  }

  let input = sourcePath;
  let tempPath: string | null = null;

  ({ input, tempPath } = await resolveDecodeInput(sourcePath, photoId));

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

export function deleteFaceCrop(faceId: string): void {
  preservePersonAvatarsForFaces([faceId]);
  try {
    fs.unlinkSync(faceCropPath(faceId));
  } catch {}
}
