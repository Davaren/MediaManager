import * as fs from 'fs';
import * as path from 'path';
import { spawn } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import { parseExif } from './exifrRead';
import type { MediaKind } from '../../src/shared/types';
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from '../../src/shared/mediaKind';
import { ioSemaphore } from './semaphore';

const LIVE_PHOTO_PROBE_TIMEOUT_MS = 8_000;

export interface LivePhotoSignals {
  contentId?: string;
  embeddedMotionPhoto?: boolean;
}

export interface MotionPhotoBounds {
  variant: 'micro-video' | 'container';
  offset: number;
  length: number;
}

const UUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

const BINARY_CONTENT_ID_SCAN_BYTES = 4 * 1024 * 1024;

const IMAGE_PROBE_EXTENSIONS = new Set(['.heic', '.heif', '.jpg', '.jpeg']);
const VIDEO_PROBE_EXTENSIONS = new Set(['.mov', '.mp4', '.m4v']);

function normalizeContentId(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed.toUpperCase() : undefined;
}

function contentIdFromExifrData(data: Record<string, unknown> | undefined): string | undefined {
  if (!data) return undefined;
  const direct =
    normalizeContentId(data.ContentIdentifier) ??
    normalizeContentId(data.contentIdentifier) ??
    normalizeContentId((data as { Apple?: { ContentIdentifier?: string } }).Apple?.ContentIdentifier);
  if (direct) return direct;

  const maker = data.makerNote as Record<string, unknown> | undefined;
  if (maker) {
    const fromMaker =
      normalizeContentId(maker.ContentIdentifier) ?? normalizeContentId(maker[17] as string);
    if (fromMaker) return fromMaker;
  }

  return undefined;
}

function isEmbeddedMotionPhoto(data: Record<string, unknown> | undefined): boolean {
  return parseMotionBoundsFromExifData(data) !== undefined;
}

function num(value: unknown): number | undefined {
  if (value == null) return undefined;
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : undefined;
}

interface ContainerItem {
  mime?: string;
  length?: number;
  padding?: number;
}

function extractContainerItems(data: Record<string, unknown>): ContainerItem[] {
  const container = data.Container as Record<string, unknown> | undefined;
  const directory = container?.Directory ?? data['Container:Directory'];
  const rawItems: unknown[] = Array.isArray(directory)
    ? directory
    : directory && typeof directory === 'object'
      ? Object.values(directory as Record<string, unknown>)
      : [];

  const items: ContainerItem[] = [];
  for (const entry of rawItems) {
    if (!entry || typeof entry !== 'object') continue;
    const row = entry as Record<string, unknown>;
    items.push({
      mime: typeof row.Mime === 'string' ? row.Mime : typeof row['Item:Mime'] === 'string' ? String(row['Item:Mime']) : undefined,
      length: num(row.Length ?? row['Item:Length']),
      padding: num(row.Padding ?? row['Item:Padding']) ?? 0,
    });
  }
  return items;
}

export function parseMotionBoundsFromExifData(
  data: Record<string, unknown> | undefined,
  fileSize?: number,
): MotionPhotoBounds | undefined {
  if (!data) return undefined;

  const gcamera = data.GCamera as Record<string, unknown> | undefined;
  const microVideo = data.MicroVideo ?? gcamera?.MicroVideo;
  const microOffset = num(data.MicroVideoOffset ?? gcamera?.MicroVideoOffset);

  if ((microVideo === 1 || microVideo === '1' || microVideo === true) && microOffset && fileSize) {
    if (microOffset < fileSize) {
      return {
        variant: 'micro-video',
        offset: fileSize - microOffset,
        length: microOffset,
      };
    }
  }

  const motionPhoto =
    data.MotionPhoto ??
    gcamera?.MotionPhoto ??
    (data as { Camera?: { MotionPhoto?: unknown } }).Camera?.MotionPhoto;
  if (motionPhoto !== 1 && motionPhoto !== '1' && motionPhoto !== true) return undefined;

  const items = extractContainerItems(data);
  if (items.length === 0) return undefined;

  let offset = 0;
  for (const item of items) {
    const length = item.length ?? 0;
    const padding = item.padding ?? 0;
    if (item.mime?.startsWith('video/')) {
      if (length > 0 && (!fileSize || offset + length <= fileSize)) {
        return { variant: 'container', offset, length };
      }
      return undefined;
    }
    offset += length + padding;
  }

  return undefined;
}

export async function readMotionPhotoBounds(filePath: string): Promise<MotionPhotoBounds | undefined> {
  try {
    const stat = await fs.promises.stat(filePath);
    const data = (await parseExif(filePath, {
      xmp: true,
      mergeOutput: true,
      translateKeys: false,
      translateValues: false,
    })) as Record<string, unknown> | undefined;
    return parseMotionBoundsFromExifData(data, stat.size);
  } catch {
    return undefined;
  }
}

/** Parse ffmpeg stderr for Apple QuickTime content identifier. */
export function parseVideoContentIdentifier(stderr: string): string | undefined {
  const patterns = [
    /com\.apple\.quicktime\.content\.identifier\s*:\s*([0-9A-F-]{36})/i,
    /ContentIdentifier\s*:\s*([0-9A-F-]{36})/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(stderr);
    const id = normalizeContentId(match?.[1]);
    if (id) return id;
  }
  return undefined;
}

/** True when a still file embeds the given Apple Content Identifier as ASCII (common in HEIC). */
export async function fileContainsContentId(
  filePath: string,
  contentId: string,
): Promise<boolean> {
  const normalized = normalizeContentId(contentId);
  if (!normalized) return false;
  try {
    const handle = await fs.promises.open(filePath, 'r');
    try {
      const buffer = Buffer.alloc(BINARY_CONTENT_ID_SCAN_BYTES);
      const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
      if (bytesRead === 0) return false;
      return buffer.subarray(0, bytesRead).includes(Buffer.from(normalized, 'ascii'));
    } finally {
      await handle.close();
    }
  } catch {
    return false;
  }
}

async function readImageSignals(filePath: string): Promise<LivePhotoSignals> {
  try {
    const data = (await parseExif(filePath, {
      xmp: true,
      makerNote: true,
      mergeOutput: true,
      translateKeys: false,
      translateValues: false,
    })) as Record<string, unknown> | undefined;
    const contentId = contentIdFromExifrData(data);
    const embeddedMotionPhoto = isEmbeddedMotionPhoto(data);
    return {
      ...(contentId ? { contentId } : {}),
      ...(embeddedMotionPhoto ? { embeddedMotionPhoto: true } : {}),
    };
  } catch {
    return {};
  }
}

async function readVideoSignals(filePath: string): Promise<LivePhotoSignals> {
  try {
    const stderr = await runFfmpegProbe(['-nostdin', '-i', filePath]);
    const contentId = parseVideoContentIdentifier(stderr);
    return contentId ? { contentId } : {};
  } catch {
    return {};
  }
}

function runFfmpegProbe(args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    const proc = spawn(ffmpegPath as unknown as string, args, {
      windowsHide: process.platform === 'win32',
    });
    let stderr = '';
    const timer = setTimeout(() => {
      proc.kill('SIGKILL');
      reject(new Error(`ffmpeg probe timed out after ${LIVE_PHOTO_PROBE_TIMEOUT_MS}ms`));
    }, LIVE_PHOTO_PROBE_TIMEOUT_MS);
    proc.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    proc.on('error', (err) => {
      clearTimeout(timer);
      reject(err);
    });
    proc.on('close', () => {
      clearTimeout(timer);
      resolve(stderr);
    });
  });
}

export function isLivePhotoProbeCandidate(kind: MediaKind, ext: string): boolean {
  const lower = ext.toLowerCase();
  if (kind === 'photo' && IMAGE_PROBE_EXTENSIONS.has(lower)) return true;
  if (kind === 'video' && VIDEO_PROBE_EXTENSIONS.has(lower)) return true;
  return false;
}

export async function readLivePhotoSignals(
  filePath: string,
  kind: MediaKind,
  ext: string,
): Promise<LivePhotoSignals> {
  const lower = ext.toLowerCase();
  if (kind === 'photo' && IMAGE_PROBE_EXTENSIONS.has(lower)) {
    return ioSemaphore.acquire(() => readImageSignals(filePath));
  }
  if (kind === 'video' && VIDEO_PROBE_EXTENSIONS.has(lower)) {
    return ioSemaphore.acquire(() => readVideoSignals(filePath));
  }
  if (kind === 'photo' && IMAGE_EXTENSIONS.has(lower)) {
    return ioSemaphore.acquire(() => readImageSignals(filePath));
  }
  if (kind === 'video' && VIDEO_EXTENSIONS.has(lower)) {
    return ioSemaphore.acquire(() => readVideoSignals(filePath));
  }
  return {};
}
