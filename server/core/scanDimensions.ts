import sharp from 'sharp';
import { isHeicPath } from './heic';
import { isBmpPath } from './bmp';

/** Cheap metadata-only dimension probe for photos during folder scan (no pixel decode). */
export async function readScanDimensions(
  filePath: string,
  ext: string,
  kind: string,
): Promise<{ width?: number; height?: number }> {
  if (kind !== 'photo') return {};
  // HEIC/BMP need conversion paths that are too heavy for the scan hot loop; filled on first serve/edit.
  if (isHeicPath(filePath) || isBmpPath(filePath, ext)) return {};

  try {
    const meta = await sharp(filePath, { sequentialRead: true, failOn: 'none' }).metadata();
    if (meta.width && meta.height && meta.width > 0 && meta.height > 0) {
      return { width: meta.width, height: meta.height };
    }
  } catch {
    /* unreadable or unsupported at scan time */
  }
  return {};
}
