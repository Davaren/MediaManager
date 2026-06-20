import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import sharp from 'sharp';
import type { VideoFaceMode } from '../../../src/shared/types';
import { extractFfmpegFrame, runFfmpeg } from '../ffmpeg';
import { decodeSemaphore, videoThumbSemaphore } from '../semaphore';
import type { DecodedImage } from './imageDecode';
import type { DetectedFace } from './faceAnalysis';
import { cosineSimilarity } from './personMatching';

const ANALYSIS_MAX_DIM = 1280;
const MAX_SAMPLE_FRAMES = 8;

export interface VideoFrameExtraction {
  buffer: Buffer;
  durationMs?: number;
}

export function parseVideoDurationMs(stderr: string): number | undefined {
  const m = stderr.match(/Duration:\s*(\d+):(\d+):(\d+(?:\.\d+)?)/);
  if (!m) return undefined;
  return Math.round((Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3])) * 1000);
}

/** Extracts a poster frame (fast keyframe seek first, then ~1s, then full decode). */
export async function extractVideoPosterBuffer(sourcePath: string): Promise<VideoFrameExtraction> {
  const seeks: (string | undefined)[] = ['0', '1', undefined];
  let lastErr: Error | undefined;
  for (const seek of seeks) {
    try {
      const { buffer, stderr } =
        seek !== undefined
          ? await extractFfmpegFrame(sourcePath, seek)
          : await extractFfmpegFrame(sourcePath);
      return { buffer, durationMs: parseVideoDurationMs(stderr) };
    } catch (err) {
      lastErr = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastErr ?? new Error(`ffmpeg could not extract a frame from ${sourcePath}`);
}

export async function probeVideoDurationMs(sourcePath: string): Promise<number | undefined> {
  try {
    const stderr = await runFfmpeg(['-i', sourcePath, '-f', 'null', '-']);
    return parseVideoDurationMs(stderr);
  } catch {
    return undefined;
  }
}

/** Evenly spaced seek positions in seconds for multi-frame face sampling. */
export function computeVideoSampleSeekSeconds(
  durationMs: number,
  maxFrames = MAX_SAMPLE_FRAMES,
): string[] {
  if (!Number.isFinite(durationMs) || durationMs <= 0) return ['0'];
  const durationSec = durationMs / 1000;
  const frameCount = Math.min(maxFrames, Math.max(1, Math.round(durationSec / 30) + 1));
  if (frameCount === 1) return ['0'];
  const endSec = Math.max(0, durationSec - 0.25);
  const seeks: string[] = [];
  for (let i = 0; i < frameCount; i++) {
    const ratio = frameCount === 1 ? 0 : i / (frameCount - 1);
    seeks.push(String(Math.min(endSec, ratio * endSec)));
  }
  return seeks;
}

async function decodeJpegBufferToDecodedImage(buffer: Buffer): Promise<DecodedImage | null> {
  try {
    return await decodeSemaphore.acquire(async () => {
      const pipeline = sharp(buffer, { sequentialRead: true, failOn: 'none' }).rotate();
      const meta = await pipeline.metadata();
      if (!meta.width || !meta.height) return null;

      const scale = Math.min(1, ANALYSIS_MAX_DIM / Math.max(meta.width, meta.height));
      const width = Math.max(1, Math.round(meta.width * scale));
      const height = Math.max(1, Math.round(meta.height * scale));

      const data = await sharp(buffer, { sequentialRead: true, failOn: 'none' })
        .rotate()
        .resize(width, height, { fit: 'inside', withoutEnlargement: true })
        .ensureAlpha()
        .raw()
        .toBuffer();

      return { width, height, data };
    });
  } catch {
    return null;
  }
}

export async function decodeVideoPosterFrame(sourcePath: string): Promise<DecodedImage | null> {
  const { buffer } = await videoThumbSemaphore.acquire(() => extractVideoPosterBuffer(sourcePath));
  return decodeJpegBufferToDecodedImage(buffer);
}

export async function decodeVideoSampleFrames(
  sourcePath: string,
  durationMs?: number,
): Promise<{ decoded: DecodedImage[]; durationMs?: number }> {
  let resolvedDuration = durationMs;
  if (resolvedDuration === undefined || resolvedDuration <= 0) {
    resolvedDuration = await probeVideoDurationMs(sourcePath);
  }
  const seeks = computeVideoSampleSeekSeconds(resolvedDuration ?? 0);

  const decoded: DecodedImage[] = [];
  let probedDuration = resolvedDuration;

  await videoThumbSemaphore.acquire(async () => {
    for (const seek of seeks) {
      try {
        const { buffer, stderr } = await extractFfmpegFrame(sourcePath, seek);
        if (probedDuration === undefined) {
          probedDuration = parseVideoDurationMs(stderr) ?? probedDuration;
        }
        const image = await decodeJpegBufferToDecodedImage(buffer);
        if (image) decoded.push(image);
      } catch {
        /* skip failed frame */
      }
    }
    if (decoded.length === 0) {
      try {
        const poster = await extractVideoPosterBuffer(sourcePath);
        probedDuration = poster.durationMs ?? probedDuration;
        const image = await decodeJpegBufferToDecodedImage(poster.buffer);
        if (image) decoded.push(image);
      } catch {
        /* ignore */
      }
    }
  });

  return { decoded, durationMs: probedDuration };
}

export async function decodeVideoFramesForFacePipeline(
  sourcePath: string,
  mode: Exclude<VideoFaceMode, 'off'>,
  durationMs?: number,
): Promise<{ primaryDecoded: DecodedImage | null; allDecoded: DecodedImage[] }> {
  if (mode === 'poster') {
    const primaryDecoded = await decodeVideoPosterFrame(sourcePath);
    return {
      primaryDecoded,
      allDecoded: primaryDecoded ? [primaryDecoded] : [],
    };
  }

  let resolvedDuration = durationMs;
  if (resolvedDuration === undefined || resolvedDuration <= 0) {
    resolvedDuration = await probeVideoDurationMs(sourcePath);
  }
  const { decoded } = await decodeVideoSampleFrames(sourcePath, resolvedDuration ?? 0);
  return {
    primaryDecoded: decoded[0] ?? null,
    allDecoded: decoded,
  };
}

export interface DetectedFaceWithSource extends DetectedFace {
  sourceDecoded?: DecodedImage;
}

/** Merge detections across frames; keep highest-confidence face per embedding cluster. */
export function mergeDetectedFacesAcrossFrames(
  detections: DetectedFaceWithSource[],
  clusterThreshold: number,
  embedEnabled: boolean,
): DetectedFaceWithSource[] {
  if (detections.length === 0) return [];
  if (!embedEnabled) {
    return [...detections].sort((a, b) => b.confidence - a.confidence);
  }

  const sorted = [...detections].sort((a, b) => b.confidence - a.confidence);
  const merged: DetectedFaceWithSource[] = [];

  for (const candidate of sorted) {
    if (candidate.embedding.length === 0) {
      merged.push(candidate);
      continue;
    }
    let matched = false;
    for (const kept of merged) {
      if (kept.embedding.length === 0) continue;
      if (cosineSimilarity(candidate.embedding, kept.embedding) >= clusterThreshold) {
        matched = true;
        break;
      }
    }
    if (!matched) merged.push(candidate);
  }

  return merged;
}

/** Write poster frame JPEG for sharp-based face crop paths. */
export async function writeVideoPosterTempJpeg(
  sourcePath: string,
  photoId: string,
): Promise<string> {
  const { buffer } = await videoThumbSemaphore.acquire(() => extractVideoPosterBuffer(sourcePath));
  const tempPath = path.join(os.tmpdir(), `pm-video-face-${photoId}-${process.pid}.jpg`);
  await fs.promises.writeFile(tempPath, buffer);
  return tempPath;
}
