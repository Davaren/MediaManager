import * as path from 'path';
import sharp from 'sharp';
import { Canvas, Image } from 'canvas';
import { renderPath } from '../edits';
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

export async function resolveDecodeInput(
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

export async function cleanupDecodeTempPath(tempPath: string | null): Promise<void> {
  if (!tempPath) return;
  try {
    const fs = await import('fs');
    fs.unlinkSync(tempPath);
  } catch {}
}

async function decodeToRgba(
  input: string,
  options: { autoOrient: boolean; maxDim: number; sharpOpts?: Record<string, unknown> },
): Promise<{ width: number; height: number; data: Buffer } | null> {
  const sharpOpts = { sequentialRead: true, failOn: 'none' as const, ...options.sharpOpts };
  const pipeline = options.autoOrient ? sharp(input, sharpOpts).rotate() : sharp(input, sharpOpts);
  const meta = await pipeline.metadata();
  if (!meta.width || !meta.height) return null;

  const scale = Math.min(1, options.maxDim / Math.max(meta.width, meta.height));
  const width = Math.max(1, Math.round(meta.width * scale));
  const height = Math.max(1, Math.round(meta.height * scale));

  const data = await (options.autoOrient ? sharp(input, sharpOpts).rotate() : sharp(input, sharpOpts))
    .resize(width, height, { fit: 'inside', withoutEnlargement: true })
    .ensureAlpha()
    .raw()
    .toBuffer();

  return { width, height, data };
}

/** Decode without applying EXIF orientation — for misorientation detection. */
export async function decodeImageRaw(
  filePath: string,
  photoId: string,
): Promise<DecodedImage | null> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);

  try {
    return await decodeSemaphore.acquire(async () => {
      const decoded = await decodeToRgba(input, { autoOrient: false, maxDim: 1280, sharpOpts: { autoOrient: false } });
      if (!decoded) return null;
      return { ...decoded, ...(tempPath ? { tempPath } : {}) };
    });
  } catch {
    return null;
  } finally {
    await cleanupDecodeTempPath(tempPath);
  }
}

/** Decode a display/render bitmap (no HEIC/BMP conversion, no EXIF). */
export async function decodeBitmapFile(filePath: string): Promise<DecodedImage | null> {
  try {
    return await decodeSemaphore.acquire(async () => {
      const decoded = await decodeToRgba(filePath, { autoOrient: false, maxDim: 1280 });
      return decoded;
    });
  } catch {
    return null;
  }
}

/** Decode for face/scene analysis; skips EXIF re-orient on edit renders. */
export async function decodePhotoForFacePipeline(
  sourcePath: string,
  photoId: string,
): Promise<DecodedImage | null> {
  if (sourcePath === renderPath(photoId)) {
    return decodeBitmapFile(sourcePath);
  }
  return decodeImageForAnalysis(sourcePath, photoId);
}

export async function decodeImageForAnalysis(
  filePath: string,
  photoId: string,
): Promise<DecodedImage | null> {
  const { input, tempPath } = await resolveDecodeInput(filePath, photoId);

  try {
    return await decodeSemaphore.acquire(async () => {
      const decoded = await decodeToRgba(input, { autoOrient: true, maxDim: 1280 });
      if (!decoded) return null;
      return { ...decoded, ...(tempPath ? { tempPath } : {}) };
    });
  } catch {
    return null;
  } finally {
    await cleanupDecodeTempPath(tempPath);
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
    await cleanupDecodeTempPath(tempPath);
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
