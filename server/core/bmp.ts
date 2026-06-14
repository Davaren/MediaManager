import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { runFfmpeg } from './ffmpeg';
import { decodeSemaphore } from './semaphore';

export const BMP_EXTENSIONS = new Set(['.bmp', '.dib']);

function hasBmpMagic(filePath: string): boolean {
  try {
    const fd = fs.openSync(filePath, 'r');
    const buf = Buffer.alloc(2);
    fs.readSync(fd, buf, 0, 2, 0);
    fs.closeSync(fd);
    return buf[0] === 0x42 && buf[1] === 0x4d;
  } catch {
    return false;
  }
}

/** True when the path, declared ext, or file header indicates BMP/DIB. */
export function isBmpPath(filePath: string, ext?: string): boolean {
  if (BMP_EXTENSIONS.has(path.extname(filePath).toLowerCase())) return true;
  if (ext && BMP_EXTENSIONS.has(ext.toLowerCase())) return true;
  return hasBmpMagic(filePath);
}

/** Decodes BMP/DIB to PNG via ffmpeg (sharp cannot read BMP). Caller must delete the temp file. */
export async function bmpToTempPng(sourcePath: string, tag: string): Promise<string> {
  return decodeSemaphore.acquire(async () => {
    const pngPath = path.join(os.tmpdir(), `pm-bmp-${tag}-${process.pid}.png`);
    await runFfmpeg(['-i', sourcePath, '-frames:v', '1', '-y', pngPath]);
    if (!fs.existsSync(pngPath) || fs.statSync(pngPath).size === 0) {
      throw new Error(`Could not decode BMP: ${sourcePath}`);
    }
    return pngPath;
  });
}
