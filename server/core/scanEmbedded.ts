import * as path from 'path';

import { captureDateFromExifRecord, IMAGE_EMBEDDED_EXIF_PICK } from './capture/imageEmbedded';

import { readVideoEmbeddedCapture, supportsVideoContainerDate } from './capture/videoEmbedded';

import { parseExif } from './exifrRead';

import { supportsExifDate } from '../../src/shared/mediaExtensions';

import type { EmbeddedCaptureHint } from '../../src/shared/captureTaken';

import { isValidGpsCoordinate, normalizeGps } from './geo/geoUtils';



export interface ScanEmbeddedHints {

  embeddedCapture?: EmbeddedCaptureHint;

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



/** Read capture date and GPS from embedded metadata in a single parse during folder scans. */

export async function readScanEmbeddedHints(

  filePath: string,

  ext: string,

): Promise<ScanEmbeddedHints> {

  const lower = ext.toLowerCase();



  if (supportsVideoContainerDate(lower)) {

    const embeddedCapture = await readVideoEmbeddedCapture(filePath, lower);

    return embeddedCapture ? { embeddedCapture } : {};

  }



  const supportsEmbedded =

    supportsExifDate(lower) ||

    ['.jpg', '.jpeg', '.png', '.tif', '.tiff', '.webp'].includes(lower);

  if (!supportsEmbedded) return {};



  try {

    const data = (await parseExif(filePath, {

      pick: [

        ...IMAGE_EMBEDDED_EXIF_PICK,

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

      iptc: true,

    })) as Record<string, unknown> | undefined;

    if (!data) return {};



    const hints: ScanEmbeddedHints = {};

    const embeddedCapture = captureDateFromExifRecord(data);

    if (embeddedCapture) hints.embeddedCapture = embeddedCapture;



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


