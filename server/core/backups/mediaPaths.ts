import * as path from 'path';
import type { BackupMediaSource } from '../../../src/shared/types';
import { AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, VIDEO_EXTENSIONS } from '../scanner';

export function isBackupMediaExtension(ext: string): boolean {
  const lower = ext.toLowerCase();
  return IMAGE_EXTENSIONS.has(lower) || VIDEO_EXTENSIONS.has(lower) || AUDIO_EXTENSIONS.has(lower);
}

export function isBackupMusicPath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/').toLowerCase();
  const ext = path.extname(normalized);
  if (!AUDIO_EXTENSIONS.has(ext)) return false;
  return (
    normalized.includes('itunes_control/music/') ||
    normalized.includes('musiclibrary/') ||
    /(?:^|[/])music[/]/.test(normalized) ||
    normalized.includes('/media/audio/') ||
    normalized.includes('/android/media/') && normalized.includes('/audio/')
  );
}

export function isBackupMediaPath(relativePath: string): boolean {
  const ext = path.extname(relativePath).toLowerCase();
  if (IMAGE_EXTENSIONS.has(ext) || VIDEO_EXTENSIONS.has(ext)) return true;
  return isBackupMusicPath(relativePath);
}

export function classifyBackupMediaSource(relativePath: string): BackupMediaSource {
  if (relativePath.includes('Library/SMS/Attachments/')) return 'messages';
  if (isBackupMusicPath(relativePath)) return 'music';
  return 'camera';
}

export function isBackupCameraDomainPath(relativePath: string, domain: string): boolean {
  return (
    domain === 'CameraRollDomain' ||
    domain === 'MediaDomain' ||
    relativePath.startsWith('Media/DCIM/') ||
    relativePath.includes('Library/SMS/Attachments/')
  );
}

export function isBackupMusicDomainPath(relativePath: string): boolean {
  const normalized = relativePath.replace(/\\/g, '/');
  return (
    normalized.startsWith('iTunes_Control/Music/') ||
    normalized.startsWith('MusicLibrary/') ||
    isBackupMusicPath(relativePath)
  );
}
