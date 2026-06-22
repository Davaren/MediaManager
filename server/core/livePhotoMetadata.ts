import * as path from 'path';
import { parseExif } from './exifrRead';
import type { MediaKind } from '../../src/shared/types';
import { IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from '../../src/shared/mediaKind';
import { runFfmpeg } from './ffmpeg';
import { ioSemaphore } from './semaphore';

export interface LivePhotoSignals {
  contentId?: string;
  embeddedMotionPhoto?: boolean;
}

const UUID_RE =
  /[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}/i;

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
  if (!data) return false;
  const motion =
    data.MotionPhoto ??
    data.MicroVideo ??
    (data as { GCamera?: { MotionPhoto?: unknown; MicroVideo?: unknown } }).GCamera?.MotionPhoto ??
    (data as { GCamera?: { MotionPhoto?: unknown; MicroVideo?: unknown } }).GCamera?.MicroVideo;
  return motion === 1 || motion === '1' || motion === true;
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
    const stderr = await runFfmpeg(['-i', filePath]);
    const contentId = parseVideoContentIdentifier(stderr);
    return contentId ? { contentId } : {};
  } catch {
    return {};
  }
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
