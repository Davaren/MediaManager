import * as path from 'path';
import { parseExif } from './exifrRead';
import { supportsExifDate } from '../../src/shared/mediaExtensions';
import { isValidGpsCoordinate, normalizeGps } from './geo/geoUtils';

export interface ScanEmbeddedHints {
  exifDateMs?: number;
  exifGps?: { latitude: number; longitude: number };
  width?: number;
  height?: number;
}

function positiveInt(value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0) return undefined;
  return Math.round(value);
}

function pickDimensions(data: Record<string, unknown>): { width?: number; height?: number } {
  const width =
    positiveInt(data.ExifImageWidth) ??
    positiveInt(data.ImageWidth) ??
    positiveInt(data.PixelXDimension);
  const height =
    positiveInt(data.ExifImageHeight) ??
    positiveInt(data.ImageHeight) ??
    positiveInt(data.PixelYDimension);
  if (width && height) return { width, height };
  return {};
}

function dateToMs(value: unknown): number | undefined {
  if (value instanceof Date) {
    const ms = value.getTime();
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
    return value > 1e12 ? Math.round(value) : Math.round(value * 1000);
  }
  if (typeof value === 'string') {
    const ms = Date.parse(value);
    return Number.isFinite(ms) && ms > 0 ? ms : undefined;
  }
  return undefined;
}

/** Read capture date and GPS from EXIF in a single parse during folder scans. */
export async function readScanEmbeddedHints(
  filePath: string,
  ext: string,
): Promise<ScanEmbeddedHints> {
  const lower = ext.toLowerCase();
  const supportsEmbedded =
    supportsExifDate(lower) ||
    ['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp'].includes(lower);
  if (!supportsEmbedded) return {};

  try {
    const data = (await parseExif(filePath, {
      pick: [
        'DateTimeOriginal',
        'CreateDate',
        'ModifyDate',
        'latitude',
        'longitude',
        'ImageWidth',
        'ImageHeight',
        'ExifImageWidth',
        'ExifImageHeight',
        'PixelXDimension',
        'PixelYDimension',
      ],
      reviveValues: true,
    })) as Record<string, unknown> | undefined;
    if (!data) return {};

    const hints: ScanEmbeddedHints = {};
    const exifDateMs =
      dateToMs(data.DateTimeOriginal) ??
      dateToMs(data.CreateDate) ??
      dateToMs(data.ModifyDate);
    if (exifDateMs !== undefined) hints.exifDateMs = exifDateMs;

    const lat = typeof data.latitude === 'number' ? data.latitude : undefined;
    const lon = typeof data.longitude === 'number' ? data.longitude : undefined;
    if (lat !== undefined && lon !== undefined) {
      const gps = normalizeGps(lat, lon);
      if (isValidGpsCoordinate(gps.latitude, gps.longitude)) {
        hints.exifGps = gps;
      }
    }

    const dims = pickDimensions(data);
    if (dims.width) hints.width = dims.width;
    if (dims.height) hints.height = dims.height;

    return hints;
  } catch {
    return {};
  }
}
