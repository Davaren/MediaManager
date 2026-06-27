import type { MediaKind, PhotoSummary } from './types';

export const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.bmp',
  '.dib',
  '.tif',
  '.tiff',
  '.avif',
  '.heic',
  '.heif',
]);

export const VIDEO_EXTENSIONS = new Set(['.mp4', '.mov', '.m4v', '.webm', '.mkv', '.avi', '.3gp']);

/** Containers/codecs the built-in HTML5 player can play without server-side transcoding. */
export const BROWSER_PLAYABLE_VIDEO_EXTENSIONS = new Set(['.mp4', '.m4v', '.webm']);

export function isBrowserPlayableVideo(ext: string): boolean {
  return BROWSER_PLAYABLE_VIDEO_EXTENSIONS.has(ext.toLowerCase());
}

export function needsVideoTranscodeForPlayback(ext: string): boolean {
  const lower = ext.toLowerCase();
  return VIDEO_EXTENSIONS.has(lower) && !BROWSER_PLAYABLE_VIDEO_EXTENSIONS.has(lower);
}

export const AUDIO_EXTENSIONS = new Set([
  '.mp3',
  '.m4a',
  '.aac',
  '.flac',
  '.wav',
  '.ogg',
  '.opus',
  '.wma',
  '.aiff',
  '.aif',
  '.alac',
]);

export function mediaKind(ext: string): MediaKind {
  const lower = ext.toLowerCase();
  if (VIDEO_EXTENSIONS.has(lower)) return 'video';
  if (AUDIO_EXTENSIONS.has(lower)) return 'audio';
  return 'photo';
}

export function effectiveMediaKind(photo: Pick<PhotoSummary, 'kind' | 'ext'>): MediaKind {
  return photo.kind ?? mediaKind(photo.ext);
}

/** Video or audio — playable media that skips photo-only features (edit, similar). */
export function isPlayableMedia(photo: Pick<PhotoSummary, 'kind' | 'ext'>): boolean {
  const kind = effectiveMediaKind(photo);
  return kind === 'video' || kind === 'audio';
}

/** Photos and videos eligible for AI face analysis (audio excluded). */
export function isFaceAnalyzableMedia(photo: Pick<PhotoSummary, 'kind' | 'ext'>): boolean {
  const kind = effectiveMediaKind(photo);
  return kind === 'photo' || kind === 'video';
}
