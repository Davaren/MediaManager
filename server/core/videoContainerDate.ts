import * as path from 'path';
import { runFfmpeg } from './ffmpeg';

const VIDEO_DATE_EXTENSIONS = new Set(['.mov', '.mp4', '.m4v']);

export function supportsVideoContainerDate(ext: string): boolean {
  return VIDEO_DATE_EXTENSIONS.has(ext.toLowerCase());
}

/** Parse ISO-ish timestamp from ffmpeg metadata stderr lines. */
export function parseVideoContainerDateMs(stderr: string): number | undefined {
  const patterns = [
    /creation_time\s*:\s*(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?)/gi,
    /creationdate\s*:\s*(\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:?\d{2})?)/gi,
  ];

  let earliest: number | undefined;
  for (const pattern of patterns) {
    for (const match of stderr.matchAll(pattern)) {
      const raw = match[1];
      if (!raw) continue;
      const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
      const iso =
        /[zZ]$/.test(normalized) || /[+-]\d{2}:\d{2}$/.test(normalized)
          ? normalized
          : `${normalized}Z`;
      const ms = Date.parse(iso);
      if (!Number.isFinite(ms) || ms <= 0) continue;
      if (earliest === undefined || ms < earliest) earliest = ms;
    }
  }
  return earliest;
}

/** Read capture time from video container metadata via ffmpeg probe stderr. */
export async function readVideoContainerDateMs(
  filePath: string,
  ext?: string,
): Promise<number | undefined> {
  const lower = (ext ?? path.extname(filePath)).toLowerCase();
  if (!supportsVideoContainerDate(lower)) return undefined;

  try {
    const stderr = await runFfmpeg(['-hide_banner', '-i', filePath]);
    return parseVideoContainerDateMs(stderr);
  } catch {
    return undefined;
  }
}
