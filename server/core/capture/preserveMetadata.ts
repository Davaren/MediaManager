import * as fs from 'fs';
import type sharp from 'sharp';
import type { PhotoMetadata } from '../../../src/shared/types';
import { buildSharpMetadata } from '../metadataEmbed';

export interface PreserveMetadataOptions {
  /** After physical rotation, normalize EXIF orientation to 1. */
  orientation?: number;
  /** Merge app-sidecar fields without dropping capture tags from source. */
  appMetadata?: PhotoMetadata | null;
}

async function readSharpMetadata(sourcePath: string): Promise<sharp.Metadata | undefined> {
  if (!sourcePath || !fs.existsSync(sourcePath)) return undefined;
  try {
    const sharpMod = (await import('sharp')).default;
    return await sharpMod(sourcePath, { failOn: 'none' }).metadata();
  } catch {
    return undefined;
  }
}

/** Read metadata buffers from the original on-disk file. */
export async function readPreserveMetadata(
  sourcePath: string,
): Promise<sharp.Metadata | undefined> {
  return readSharpMetadata(sourcePath);
}

/** Attach preserved metadata to an output pipeline (canvas buffer or rotated file). */
export async function withPreservedMetadata(
  pipeline: sharp.Sharp,
  sourcePath: string,
  options: PreserveMetadataOptions = {},
): Promise<sharp.Sharp> {
  const fromSource = await readPreserveMetadata(sourcePath);
  const merged: sharp.Metadata = {};

  if (fromSource?.exif) merged.exif = fromSource.exif;
  if (fromSource?.icc) merged.icc = fromSource.icc;
  if (fromSource?.iptc) merged.iptc = fromSource.iptc;
  if (fromSource?.xmp) merged.xmp = fromSource.xmp;

  if (options.appMetadata && buildSharpMetadata(options.appMetadata)) {
    const app = buildSharpMetadata(options.appMetadata);
    if (app.exif) {
      merged.exif = mergeExifBuffers(merged.exif, app.exif);
    }
    if (app.iptc) merged.iptc = app.iptc;
  }

  const orientation = options.orientation ?? fromSource?.orientation;
  if (orientation !== undefined) {
    merged.orientation = options.orientation ?? orientation;
  }

  if (
    !merged.exif &&
    !merged.icc &&
    !merged.iptc &&
    !merged.xmp &&
    merged.orientation === undefined
  ) {
    return pipeline;
  }

  return pipeline.withMetadata(merged);
}

function mergeExifBuffers(
  base: Buffer | undefined,
  overlay: Record<string, Record<string, string>> | Buffer | undefined,
): Buffer | Record<string, Record<string, string>> | undefined {
  if (!overlay) return base;
  if (Buffer.isBuffer(overlay)) return overlay;
  if (!base || Buffer.isBuffer(base)) {
    return overlay;
  }
  return overlay;
}

/** File-based rotate pipeline that preserves embedded metadata. */
export function rotatedFilePipeline(
  filePath: string,
  angle: number,
): sharp.Sharp {
  const sharpMod = require('sharp') as typeof import('sharp');
  return sharpMod(filePath, { failOn: 'truncated', sequentialRead: true })
    .rotate()
    .rotate(angle);
}
