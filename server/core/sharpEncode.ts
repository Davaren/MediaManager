import type sharp from 'sharp';

export interface SharpEncodeOptions {
  quality?: number;
}

/** Encode a Sharp pipeline to a file based on output extension. */
export async function encodeImageToFile(
  pipeline: sharp.Sharp,
  ext: string,
  outPath: string,
  options: SharpEncodeOptions = {},
): Promise<void> {
  const quality = options.quality ?? 95;
  switch (ext.toLowerCase()) {
    case '.jpg':
    case '.jpeg':
      await pipeline.jpeg({ quality, mozjpeg: true }).toFile(outPath);
      break;
    case '.webp':
      await pipeline.webp({ quality }).toFile(outPath);
      break;
    case '.tif':
    case '.tiff':
      await pipeline.tiff({ quality }).toFile(outPath);
      break;
    case '.avif':
      await pipeline.avif({ quality }).toFile(outPath);
      break;
    default:
      await pipeline.png().toFile(outPath);
  }
}
