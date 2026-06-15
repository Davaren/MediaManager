import * as fs from 'fs';
import * as path from 'path';
import sharp from 'sharp';
import type { FaceBox } from '../../../src/shared/types';
import { bmpToTempPng, isBmpPath } from '../bmp';
import { getHeicDisplayPath, isHeicPath } from '../heic';
import { getUserDataDir } from '../paths';
import { decodeSemaphore } from '../semaphore';

const CROP_SIZE = 96;
const PADDING = 0.15;

let cropDir: string | null = null;

function getCropDir(): string {
  if (!cropDir) {
    cropDir = path.join(getUserDataDir(), 'face-crops');
    fs.mkdirSync(cropDir, { recursive: true });
  }
  return cropDir;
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

  if (isHeicPath(sourcePath)) {
    input = await getHeicDisplayPath(photoId, sourcePath);
  } else if (isBmpPath(sourcePath)) {
    tempPath = await bmpToTempPng(sourcePath, photoId);
    input = tempPath;
  }

  try {
    return await decodeSemaphore.acquire(async () => {
      const meta = await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .metadata();
      if (!meta.width || !meta.height) throw new Error('Cannot read image dimensions');

      const imgW = meta.width;
      const imgH = meta.height;

      const padX = box.w * PADDING;
      const padY = box.h * PADDING;
      const x = Math.max(0, (box.x - padX) * imgW);
      const y = Math.max(0, (box.y - padY) * imgH);
      const w = Math.min(imgW - x, (box.w + padX * 2) * imgW);
      const h = Math.min(imgH - y, (box.h + padY * 2) * imgH);

      const left = Math.round(x);
      const top = Math.round(y);
      const width = Math.max(1, Math.round(w));
      const height = Math.max(1, Math.round(h));

      await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .extract({ left, top, width, height })
        .resize(CROP_SIZE, CROP_SIZE, { fit: 'cover' })
        .jpeg({ quality: 85 })
        .toFile(out);

      return out;
    });
  } finally {
    if (tempPath) {
      try {
        fs.unlinkSync(tempPath);
      } catch {}
    }
  }
}

export function deleteFaceCrop(faceId: string): void {
  try {
    fs.unlinkSync(faceCropPath(faceId));
  } catch {}
}
