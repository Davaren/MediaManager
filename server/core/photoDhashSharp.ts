import sharp from 'sharp';
import {
  computeDhashFromGrayscaleBuffer,
  DHASH_HEIGHT,
  DHASH_INPUT_PIXEL_LIMIT,
  DHASH_WIDTH,
} from '../../src/shared/dhashCodec';
import type { DecodedImage } from './ai/imageDecode';

/** Decode image to 9×8 grayscale raw buffer (EXIF-oriented, shrink-on-load). */
export async function decodeDhashGrayscaleBuffer(inputPath: string): Promise<Buffer> {
  return sharp(inputPath, { sequentialRead: true, limitInputPixels: DHASH_INPUT_PIXEL_LIMIT })
    .rotate()
    .resize(DHASH_WIDTH, DHASH_HEIGHT, { fit: 'fill', fastShrinkOnLoad: true })
    .grayscale()
    .raw()
    .toBuffer();
}

export async function computeDhashFromPath(inputPath: string): Promise<string> {
  const buf = await decodeDhashGrayscaleBuffer(inputPath);
  return computeDhashFromGrayscaleBuffer(buf, DHASH_WIDTH);
}

/** dHash from an RGBA analysis decode (e.g. ffmpeg sample frame). */
export async function computeDhashFromDecodedImage(
  decoded: DecodedImage,
): Promise<string | undefined> {
  try {
    const buf = await sharp(decoded.data, {
      raw: { width: decoded.width, height: decoded.height, channels: 4 },
      sequentialRead: true,
      failOn: 'none',
    })
      .resize(DHASH_WIDTH, DHASH_HEIGHT, { fit: 'fill' })
      .grayscale()
      .raw()
      .toBuffer();
    return computeDhashFromGrayscaleBuffer(buf, DHASH_WIDTH);
  } catch {
    return undefined;
  }
}
