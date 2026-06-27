import * as path from 'path';
import type { EmbeddedCaptureHint } from '../../../src/shared/captureTaken';
import {
  parseVideoContainerDateMs,
  readVideoContainerDateMs,
  supportsVideoContainerDate,
} from '../videoContainerDate';

export { supportsVideoContainerDate, parseVideoContainerDateMs };

export async function readVideoEmbeddedCapture(
  filePath: string,
  ext?: string,
): Promise<EmbeddedCaptureHint | undefined> {
  const ms = await readVideoContainerDateMs(filePath, ext);
  if (ms === undefined) return undefined;
  return { ms, source: 'video_creation_time' };
}

export function videoEmbeddedFromMs(ms: number): EmbeddedCaptureHint {
  return { ms, source: 'video_creation_time' };
}

export function videoExt(filePath: string, ext?: string): string {
  return (ext ?? path.extname(filePath)).toLowerCase();
}
