import * as path from 'path';
import { parseExif, readExifGps as readExifGpsCoords } from './exifrRead';
import { supportsExifDate } from '../../src/shared/mediaExtensions';
import { isValidGpsCoordinate, normalizeGps } from './geo/geoUtils';

export interface ExifGpsResult {
  latitude: number;
  longitude: number;
  altitude?: number;
}

/** Read GPS coordinates from EXIF when present. */
export async function readExifGps(
  filePath: string,
  ext?: string,
): Promise<ExifGpsResult | null> {
  const lower = (ext ?? path.extname(filePath)).toLowerCase();
  if (!supportsExifDate(lower) && !['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp'].includes(lower)) {
    return null;
  }

  try {
    const data = await readExifGpsCoords(filePath);
    if (!data || !isValidGpsCoordinate(data.latitude, data.longitude)) return null;
    const { latitude, longitude } = normalizeGps(data.latitude!, data.longitude!);
    return { latitude, longitude };
  } catch {
    return null;
  }
}
