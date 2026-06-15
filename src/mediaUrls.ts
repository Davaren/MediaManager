import { isElectron, isMobile } from './platform';
import { getMobileMediaUrl, getMobileThumbUrl } from './platform/mobile/mediaUrls';

const API_BASE = import.meta.env.VITE_API_BASE ?? '/api';

export function thumbUrl(photoId: string): string {
  if (isMobile()) return getMobileThumbUrl(photoId);
  return isElectron() ? `thumb://photo/${photoId}` : `${API_BASE}/media/thumb/${photoId}`;
}

export function mediaUrl(photoId: string): string {
  if (isMobile()) return getMobileMediaUrl(photoId);
  return isElectron() ? `media://photo/${photoId}` : `${API_BASE}/media/full/${photoId}`;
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
