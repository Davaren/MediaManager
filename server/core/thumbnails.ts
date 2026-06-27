import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import type { MediaKind } from '../../src/shared/types';
import { bmpToTempPng, isBmpPath } from './bmp';
import { extractVideoPosterBuffer } from './ai/videoFrameDecode';
import { runFfmpeg } from './ffmpeg';
import { getHeicDisplayPath, isHeicPath } from './heic';
import { thumbnailPath as artifactThumbnailPath } from './artifacts/paths';
import { decodeSemaphore, videoThumbSemaphore } from './semaphore';
import { resizeThumbInWorker } from './thumbWorkerRunner';

const THUMB_SIZE = 320;

interface ThumbCacheMeta {
  mtimeMs: number;
  size: number;
}

function thumbMetaPath(out: string): string {
  return `${out}.meta.json`;
}

function readThumbCacheMeta(out: string): ThumbCacheMeta | null {
  try {
    const raw = JSON.parse(fs.readFileSync(thumbMetaPath(out), 'utf8')) as ThumbCacheMeta;
    if (typeof raw.mtimeMs === 'number' && typeof raw.size === 'number') return raw;
  } catch {
    /* missing or corrupt sidecar */
  }
  return null;
}

function writeThumbCacheMeta(out: string, sourcePath: string): void {
  try {
    const st = fs.statSync(sourcePath);
    fs.writeFileSync(
      thumbMetaPath(out),
      JSON.stringify({ mtimeMs: st.mtimeMs, size: st.size } satisfies ThumbCacheMeta),
    );
  } catch {
    /* source gone or unreadable */
  }
}

/** True when a cached thumb still matches the on-disk source file. */
function isThumbCacheValid(out: string, sourcePath: string): boolean {
  try {
    const st = fs.statSync(sourcePath);
    const meta = readThumbCacheMeta(out);
    if (meta) {
      return meta.mtimeMs === st.mtimeMs && meta.size === st.size;
    }
    // Legacy cache entries without a sidecar: accept when thumb is at least as new as source.
    return fs.statSync(out).mtimeMs >= st.mtimeMs;
  } catch {
    return false;
  }
}

function invalidateThumbCache(out: string): void {
  try {
    fs.unlinkSync(out);
  } catch {}
  try {
    fs.unlinkSync(thumbMetaPath(out));
  } catch {}
}

/** True when a disk-cached thumb exists and matches the source (skip generation). */
export function hasValidThumbnail(
  id: string,
  sourcePath: string,
  overrideSource?: string,
  locationId?: string,
): boolean {
  const out = artifactThumbnailPath(id, locationId);
  const effectiveSource = overrideSource ?? sourcePath;
  if (overrideSource) {
    // Edited renders are always regenerated on serve — never treat as warm.
    return false;
  }
  if (!fs.existsSync(out)) return false;
  return isThumbCacheValid(out, effectiveSource);
}

async function encodeThumbnail(input: string | Buffer, out: string): Promise<void> {
  if (typeof input === 'string') {
    await resizeThumbInWorker({ inputPath: input, outPath: out, thumbSize: THUMB_SIZE });
    return;
  }
  const tmp = `${out}.tmp-${process.pid}`;
  await decodeSemaphore.acquire(() =>
    sharp(input, { failOn: 'truncated', sequentialRead: true })
      .rotate()
      .resize(THUMB_SIZE, THUMB_SIZE, { fit: 'cover', position: 'attention' })
      .webp({ quality: 78 })
      .toFile(tmp),
  );
  fs.renameSync(tmp, out);
}

export function thumbnailPath(id: string, locationId?: string): string {
  return artifactThumbnailPath(id, locationId);
}

export interface ThumbnailResult {
  path: string;
  /** Set when duration was probed from video or audio. */
  durationMs?: number;
}

interface FrameExtraction {
  buffer: Buffer;
  durationMs?: number;
}

function parseDuration(stderr: string): number | undefined {
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000);
}

/** Extracts a poster frame (fast keyframe seek first, then ~1s, then full decode). */
async function extractVideoFrame(sourcePath: string): Promise<FrameExtraction> {
  return extractVideoPosterBuffer(sourcePath);
}

async function probeAudioDuration(sourcePath: string): Promise<number | undefined> {
  const stderr = await runFfmpeg(['-i', sourcePath, '-f', 'null', '-']);
  return parseDuration(stderr);
}

/** Extracts embedded album art when present; always probes duration. */
async function extractAudioArt(
  sourcePath: string,
  id: string,
): Promise<{ framePath?: string; durationMs?: number }> {
  const framePath = path.join(os.tmpdir(), `pm-audio-${id}.png`);
  let stderr = await runFfmpeg(['-i', sourcePath, '-frames:v', '1', '-y', framePath]);
  let durationMs = parseDuration(stderr);

  const produced = fs.existsSync(framePath) && fs.statSync(framePath).size > 0;
  if (!produced) {
    try {
      fs.unlinkSync(framePath);
    } catch {}
    durationMs = durationMs ?? (await probeAudioDuration(sourcePath));
    return { durationMs };
  }
  return { framePath, durationMs };
}

async function generateAudioPlaceholder(id: string): Promise<string> {
  const framePath = path.join(os.tmpdir(), `pm-audio-ph-${id}.png`);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="320" height="320" viewBox="0 0 320 320">
    <rect width="320" height="320" fill="#2a2a3e"/>
    <text x="160" y="190" font-size="120" text-anchor="middle" fill="#8888aa">&#9835;</text>
  </svg>`;
  await sharp(Buffer.from(svg)).png().toFile(framePath);
  return framePath;
}

const inFlight = new Map<string, Promise<ThumbnailResult>>();

/**
 * Returns the path to a cached thumbnail for the media file, generating it on
 * first request. Videos get a poster frame extracted with ffmpeg first.
 * Throws if the source can't be decoded.
 */
export async function getThumbnail(
  id: string,
  sourcePath: string,
  kind: MediaKind,
  overrideSource?: string,
  ext?: string,
  locationId?: string,
): Promise<ThumbnailResult> {
  const writePath = thumbnailPath(id, locationId);
  const effectiveSource = overrideSource ?? sourcePath;

  if (fs.existsSync(writePath)) {
    if (overrideSource) {
      invalidateThumbCache(writePath);
    } else if (isThumbCacheValid(writePath, effectiveSource)) {
      return { path: writePath };
    } else {
      invalidateThumbCache(writePath);
    }
  }

  const existing = inFlight.get(id);
  if (existing) return existing;

  const job = (async (): Promise<ThumbnailResult> => {
    let frame: FrameExtraction | null = null;
    let audioArt: { framePath?: string; durationMs?: number } | null = null;
    let placeholderPath: string | null = null;
    let bmpTemp: string | null = null;
    let probedDurationMs: number | undefined;
    try {
      let input: string | Buffer = effectiveSource;
      if (isHeicPath(effectiveSource)) {
        input = await getHeicDisplayPath(id, sourcePath, overrideSource, locationId);
      } else if (isBmpPath(effectiveSource, ext)) {
        bmpTemp = await bmpToTempPng(effectiveSource, id);
        input = bmpTemp;
      } else if (!overrideSource && kind === 'video') {
        frame = await videoThumbSemaphore.acquire(() => extractVideoFrame(sourcePath));
        input = frame.buffer;
      } else if (!overrideSource && kind === 'audio') {
        audioArt = await decodeSemaphore.acquire(() => extractAudioArt(sourcePath, id));
        probedDurationMs = audioArt?.durationMs;
        if (audioArt?.framePath) {
          input = audioArt.framePath;
        } else {
          placeholderPath = await generateAudioPlaceholder(id);
          input = placeholderPath;
        }
      }
      await encodeThumbnail(input, writePath);
      writeThumbCacheMeta(writePath, effectiveSource);
      return { path: writePath, durationMs: frame?.durationMs ?? probedDurationMs };
    } catch (err) {
      invalidateThumbCache(writePath);
      throw err;
    } finally {
      if (audioArt?.framePath) {
        try {
          fs.unlinkSync(audioArt.framePath);
        } catch {}
      }
      if (placeholderPath) {
        try {
          fs.unlinkSync(placeholderPath);
        } catch {}
      }
      if (bmpTemp) {
        try {
          fs.unlinkSync(bmpTemp);
        } catch {}
      }
      inFlight.delete(id);
    }
  })();

  inFlight.set(id, job);
  return job;
}

export function deleteThumbnail(id: string, locationId?: string): void {
  invalidateThumbCache(artifactThumbnailPath(id, locationId));
}

/** Moves a cached thumbnail to a new id (used when a file is moved on disk). */
export function rekeyThumbnail(oldId: string, newId: string, locationId?: string): void {
  const oldOut = artifactThumbnailPath(oldId, locationId);
  const newOut = artifactThumbnailPath(newId, locationId);
  try {
    fs.renameSync(oldOut, newOut);
  } catch {}
  try {
    fs.renameSync(thumbMetaPath(oldOut), thumbMetaPath(newOut));
  } catch {}
}
