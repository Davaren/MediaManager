import type { MediaAsset } from '@capacitor-community/media';
import type { ManagedLocation, ScanProgress } from '../../shared/types';
import { mediaKind } from '../../shared/mediaKind';
import type { MobilePhotoRecord } from './store';
import { setMobileThumbUrl } from './mediaUrls';

async function photoIdFromAsset(assetId: string): Promise<string> {
  const buffer = await crypto.subtle.digest('SHA-1', new TextEncoder().encode(assetId));
  return [...new Uint8Array(buffer)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

function parseCreationDate(value: string): number {
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : Date.now();
}

function extFromIdentifier(identifier: string): string {
  const match = identifier.match(/(\.[a-z0-9]+)$/i);
  return match ? match[1].toLowerCase() : '.jpg';
}

function nameFromIdentifier(identifier: string): string {
  const parts = identifier.split(/[/\\]/);
  return parts[parts.length - 1] || 'photo';
}

async function resolveAssetUri(media: MediaAsset): Promise<string> {
  const platform = window.Capacitor?.getPlatform?.();
  if (platform === 'ios') {
    const { Media } = await import('@capacitor-community/media');
    const result = await Media.getMediaByIdentifier({ identifier: media.identifier });
    return result.path;
  }
  return media.identifier;
}

function thumbDataUrl(media: MediaAsset): string {
  if (!media.data) return '';
  return media.data.startsWith('data:') ? media.data : `data:image/jpeg;base64,${media.data}`;
}

export async function scanGalleryLocation(
  location: ManagedLocation,
  onProgress: (progress: ScanProgress) => void,
): Promise<Record<string, MobilePhotoRecord>> {
  const { Media } = await import('@capacitor-community/media');
  const photos: Record<string, MobilePhotoRecord> = {};
  const pageSize = 100;
  let quantity = pageSize;
  let lastCount = 0;

  while (true) {
    const batch = await Media.getMedias({
      quantity,
      types: 'all',
      sort: [{ key: 'creationDate', ascending: false }],
      thumbnailWidth: 320,
      thumbnailHeight: 320,
      thumbnailQuality: 80,
    });
    const newMedias = batch.medias.slice(lastCount);
    for (const media of newMedias) {
      const assetId = media.identifier;
      const id = await photoIdFromAsset(assetId);
      const uri = await resolveAssetUri(media);
      const mtimeMs = parseCreationDate(media.creationDate);
      const ext = extFromIdentifier(uri || assetId);
      const kindFromExt = mediaKind(ext);
      const kind =
        kindFromExt === 'audio' ? 'audio' : media.duration !== undefined ? 'video' : 'photo';
      const thumb = thumbDataUrl(media);
      if (thumb) setMobileThumbUrl(id, thumb);

      photos[id] = {
        id,
        path: uri,
        assetUri: uri,
        assetId,
        locationId: location.id,
        name: nameFromIdentifier(uri || assetId),
        ext,
        kind,
        size: 0,
        mtimeMs,
        width: media.fullWidth,
        height: media.fullHeight,
        durationMs: media.duration !== undefined ? media.duration * 1000 : undefined,
      };
    }

    const processed = Object.keys(photos).length;
    onProgress({
      locationId: location.id,
      phase: batch.medias.length < quantity ? 'done' : 'indexing',
      found: batch.medias.length,
      processed,
    });

    if (batch.medias.length < quantity) break;
    lastCount = batch.medias.length;
    quantity += pageSize;
  }

  return photos;
}

export async function deleteGalleryAssets(
  items: Array<{ assetId: string; assetUri: string }>,
): Promise<void> {
  const platform = window.Capacitor?.getPlatform?.();
  if (platform !== 'android') return;

  const { Filesystem } = await import('@capacitor/filesystem');
  for (const item of items) {
    try {
      await Filesystem.deleteFile({ path: item.assetUri });
    } catch {
      // Best-effort delete; item is still removed from the local index.
    }
  }
}
