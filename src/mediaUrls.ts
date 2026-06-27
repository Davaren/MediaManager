import { isElectron, isMobile } from './platform';
import { getMobileMediaUrl, getMobileThumbUrl } from './platform/mobile/mediaUrls';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';

export function thumbUrl(photoId: string, cacheVersion?: number): string {
  const version = cacheVersion !== undefined ? `?v=${cacheVersion}` : '';
  if (isMobile()) return getMobileThumbUrl(photoId);
  return isElectron()
    ? `thumb://photo/${photoId}${version}`
    : `${API_BASE}/media/thumb/${photoId}${version}`;
}

export function mediaUrl(photoId: string): string {
  if (isMobile()) return getMobileMediaUrl(photoId);
  return isElectron() ? `media://photo/${photoId}` : `${API_BASE}/media/full/${photoId}`;
}

export function mediaMotionUrl(photoId: string): string {
  if (isMobile()) return `${API_BASE}/media/motion/${photoId}`;
  return isElectron() ? `motion://photo/${photoId}` : `${API_BASE}/media/motion/${photoId}`;
}

export function mediaDisplayUrl(photoId: string, cacheVersion?: number): string {
  const base = mediaUrl(photoId);
  if (cacheVersion === undefined || cacheVersion <= 0) return base;
  const sep = base.includes('?') ? '&' : '?';
  return `${base}${sep}v=${cacheVersion}`;
}

/** Bust media/thumb caches after edits, rotation, or file replacement. */
export function photoMediaCacheVersion(
  photo: { editUpdatedAt?: number; mtimeMs?: number },
  localVersion = 0,
): number {
  return Math.max(localVersion, photo.editUpdatedAt ?? 0, photo.mtimeMs ?? 0);
}

/** Timestamp for immediate preview/lightbox cache bust (must exceed file mtime). */
export function bumpPhotoMediaCacheVersion(): number {
  return Date.now();
}

export function downloadMediaUrl(photoId: string): string {
  if (isMobile()) return getMobileMediaUrl(photoId);
  return isElectron()
    ? `media://photo/${photoId}`
    : `${API_BASE}/media/full/${encodeURIComponent(photoId)}?download=1`;
}

export function editBaseUrl(photoId: string): string {
  if (isMobile()) return getMobileMediaUrl(photoId);
  return isElectron()
    ? `edit-base://photo/${photoId}`
    : `${API_BASE}/media/edit-base/${encodeURIComponent(photoId)}`;
}

/** Raster image URLs for avatar crop UI — try in order until one loads in an <img>. */
export function avatarCropPhotoSources(photoId: string): string[] {
  if (isMobile()) return [getMobileMediaUrl(photoId), getMobileThumbUrl(photoId)];
  return [mediaUrl(photoId), editBaseUrl(photoId), thumbUrl(photoId)];
}

export function faceUrl(faceId: string): string {
  const encoded = encodeURIComponent(faceId);
  return isElectron()
    ? `face://face/${encoded}`
    : `${API_BASE}/media/face/${encoded}`;
}

export function personAvatarUrl(personId: string, cacheVersion?: string | number): string {
  const encoded = encodeURIComponent(personId);
  const version =
    cacheVersion !== undefined && cacheVersion !== ''
      ? `?v=${encodeURIComponent(String(cacheVersion))}`
      : '';
  return isElectron()
    ? `person-avatar://${encoded}${version}`
    : `${API_BASE}/media/person-avatar/${encoded}${version}`;
}

export function characterSheetPanelUrl(
  personId: string,
  eraKey: string,
  slotKey: string,
  cacheVersion?: number,
): string {
  const pid = encodeURIComponent(personId);
  const era = encodeURIComponent(eraKey);
  const slot = encodeURIComponent(slotKey);
  const version = cacheVersion !== undefined ? `?v=${cacheVersion}` : '';
  return `${API_BASE}/media/character-sheet/${pid}/${era}/${slot}${version}`;
}

export function contactAvatarUrl(locationId: string, contactId: string): string {
  const loc = encodeURIComponent(locationId);
  const contact = encodeURIComponent(contactId);
  return isElectron()
    ? `contact-avatar://${loc}/${contact}`
    : `${API_BASE}/locations/${loc}/phone/contacts/${contact}/avatar`;
}

export function voicemailAudioUrl(locationId: string, entryId: string, download = false): string {
  const loc = encodeURIComponent(locationId);
  const entry = encodeURIComponent(entryId);
  const qs = download ? '?download=1' : '';
  return isElectron()
    ? `voicemail-audio://${loc}/${entry}${qs}`
    : `${API_BASE}/locations/${loc}/phone/voicemail/${entry}/audio${qs}`;
}

const PREVIEWABLE_APP_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.gif',
  '.webp',
  '.heic',
  '.mp4',
  '.mov',
  '.m4v',
  '.pdf',
  '.txt',
  '.json',
  '.xml',
  '.html',
  '.mp3',
  '.m4a',
]);

export function isPreviewableAppFile(name: string): boolean {
  const ext = name.includes('.') ? `.${name.split('.').pop()?.toLowerCase()}` : '';
  return PREVIEWABLE_APP_EXTENSIONS.has(ext);
}

export function appFileDownloadUrl(
  locationId: string,
  appId: string,
  relativePath: string,
  download = false,
): string {
  const loc = encodeURIComponent(locationId);
  const app = encodeURIComponent(appId);
  const filePath = encodeURIComponent(relativePath);
  const downloadQs = download ? '&download=1' : '';
  return isElectron()
    ? `app-file://${loc}/${app}?path=${filePath}${downloadQs}`
    : `${API_BASE}/locations/${loc}/phone/apps/${app}/file?path=${filePath}${downloadQs}`;
}

export function appFilePreviewUrl(locationId: string, appId: string, relativePath: string): string {
  return appFileDownloadUrl(locationId, appId, relativePath, false);
}
