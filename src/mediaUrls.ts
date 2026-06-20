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
  return isElectron() ? `edit-base://photo/${photoId}` : `${API_BASE}/media/edit-base/${photoId}`;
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
