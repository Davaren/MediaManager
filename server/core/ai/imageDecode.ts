import * as path from 'path';
import sharp from 'sharp';
import { Canvas, Image } from 'canvas';
import { getHeicDisplayPath, isHeicPath } from '../heic';
import { bmpToTempPng, isBmpPath } from '../bmp';
import { decodeSemaphore } from '../semaphore';

export interface DecodedImage {
  width: number;
  height: number;
  /** RGBA buffer */
  data: Buffer;
  tempPath?: string;
}

async function resolveDecodeInput(
  filePath: string,
  photoId: string,
): Promise<{ input: string; tempPath: string | null }> {
  let input = filePath;
  let tempPath: string | null = null;

  if (isHeicPath(filePath)) {
    input = await getHeicDisplayPath(photoId, filePath);
  } else if (isBmpPath(filePath)) {
    tempPath = await bmpToTempPng(filePath, photoId);
    input = tempPath;
  }

  return { input, tempPath };
}

async function cleanupTempPath(tempPath: string | null): Promise<void> {
  if (!tempPath) return;
  try {
    const fs = await import('fs');
    fs.unlinkSync(tempPath);
  } catch {}
}

/** Decode without applying EXIF orientation — for misorientation detection. */
export async function decodeImageRaw(
  filePath: string,
  photoId: string,
): Promise<DecodedImage | null> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);

  try {
    return await decodeSemaphore.acquire(async () => {
      const sharpOpts = { sequentialRead: true, failOn: 'none' as const, autoOrient: false };
      const meta = await sharp(input, sharpOpts).metadata();
      if (!meta.width || !meta.height) return null;

      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(meta.width, meta.height));
      const width = Math.max(1, Math.round(meta.width * scale));
      const height = Math.max(1, Math.round(meta.height * scale));

      const data = await sharp(input, sharpOpts)
        .resize(width, height, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer();

      return { width, height, data, ...(tempPath ? { tempPath } : {}) };
    });
  } catch {
    return null;
  } finally {
    await cleanupTempPath(tempPath);
  }
}

/** Decode a display/render bitmap (no HEIC/BMP conversion, no EXIF). */
export async function decodeBitmapFile(filePath: string): Promise<DecodedImage | null> {
  try {
    return await decodeSemaphore.acquire(async () => {
      const meta = await sharp(filePath, { sequentialRead: true, failOn: 'none' }).metadata();
      if (!meta.width || !meta.height) return null;

      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(meta.width, meta.height));
      const width = Math.max(1, Math.round(meta.width * scale));
      const height = Math.max(1, Math.round(meta.height * scale));

      const data = await sharp(filePath, { sequentialRead: true, failOn: 'none' })
        .resize(width, height, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer();

      return { width, height, data };
    });
  } catch {
    return null;
  }
}

export async function decodeImageForAnalysis(
  filePath: string,
  photoId: string,
): Promise<DecodedImage | null> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);

  try {
    return await decodeSemaphore.acquire(async () => {
      const pipeline = sharp(input, { sequentialRead: true, failOn: 'none' }).rotate();
      const meta = await pipeline.metadata();
      if (!meta.width || !meta.height) return null;

      const maxDim = 1280;
      const scale = Math.min(1, maxDim / Math.max(meta.width, meta.height));
      const width = Math.max(1, Math.round(meta.width * scale));
      const height = Math.max(1, Math.round(meta.height * scale));

      const data = await sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .resize(width, height, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer();

      return { width, height, data, ...(tempPath ? { tempPath } : {}) };
    });
  } catch {
    return null;
  } finally {
    await cleanupTempPath(tempPath);
  }
}

export async function imagePathToJpegBytes(filePath: string, photoId: string): Promise<Buffer | null> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);

  try {
    return await decodeSemaphore.acquire(async () => {
      return sharp(input, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .jpeg({ quality: 90 })
        .toBuffer();
    });
  } catch {
    return null;
  } finally {
    await cleanupTempPath(tempPath);
  }
}

export function decodedToCanvasImage(decoded: DecodedImage): Image {
  const canvas = new Canvas(decoded.width, decoded.height);
  const ctx = canvas.getContext('2d');
  const imageData = ctx.createImageData(decoded.width, decoded.height);
  imageData.data.set(decoded.data);
  ctx.putImageData(imageData, 0, 0);

  const img = new Image();
  img.src = canvas.toBuffer('image/png');
  return img;
}

export async function decodedToJpegBytes(decoded: DecodedImage, maxDim = 1280): Promise<Buffer | null> {
  try {
    return await decodeSemaphore.acquire(async () => {
      return sharp(decoded.data, {
        raw: { width: decoded.width, height: decoded.height, channels: 4 },
      })
        .resize(maxDim, maxDim, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 90 })
        .toBuffer();
    });
  } catch {
    return null;
  }
}

export async function decodedToBase64Jpeg(decoded: DecodedImage): Promise<string | null> {
  try {
    return await decodeSemaphore.acquire(async () => {
      const buf = await sharp(decoded.data, {
        raw: { width: decoded.width, height: decoded.height, channels: 4 },
      })
        .resize(1024, 1024, { fit: 'inside', withoutEnlargement: true })
        .jpeg({ quality: 88 })
        .toBuffer();
      return buf.toString('base64');
    });
  } catch {
    return null;
  }
}

export async function imagePathToBase64Jpeg(filePath: string, photoId: string): Promise<string | null> {
  const decoded = await decodeImageForAnalysis(filePath, photoId);
  if (!decoded) return null;
  return decodedToBase64Jpeg(decoded);
}
