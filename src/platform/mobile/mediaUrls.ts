const thumbBlobUrls = new Map<string, string>();
const mediaBlobUrls = new Map<string, string>();

export function getMobileThumbUrl(photoId: string): string {
  return thumbBlobUrls.get(photoId) ?? '';
}

export function getMobileMediaUrl(photoId: string): string {
  return mediaBlobUrls.get(photoId) ?? thumbBlobUrls.get(photoId) ?? '';
}

export function setMobileThumbUrl(photoId: string, url: string): void {
  const prev = thumbBlobUrls.get(photoId);
  if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
  thumbBlobUrls.set(photoId, url);
}

export function setMobileMediaUrl(photoId: string, url: string): void {
  const prev = mediaBlobUrls.get(photoId);
  if (prev && prev.startsWith('blob:')) URL.revokeObjectURL(prev);
  mediaBlobUrls.set(photoId, url);
}

export function clearMobileMediaUrl(photoId: string): void {
  const thumb = thumbBlobUrls.get(photoId);
  const media = mediaBlobUrls.get(photoId);
  if (thumb?.startsWith('blob:')) URL.revokeObjectURL(thumb);
  if (media?.startsWith('blob:')) URL.revokeObjectURL(media);
  thumbBlobUrls.delete(photoId);
  mediaBlobUrls.delete(photoId);
}

export async function ensureThumbDataUrl(photoId: string, assetUri: string): Promise<string> {
  const existing = thumbBlobUrls.get(photoId);
  if (existing) return existing;

  const src = resolveAssetSrc(assetUri);
  const blob = await renderThumbnailBlob(src);
  const url = URL.createObjectURL(blob);
  setMobileThumbUrl(photoId, url);
  return url;
}

export async function ensureMediaBlobUrl(photoId: string, assetUri: string): Promise<string> {
  const existing = mediaBlobUrls.get(photoId);
  if (existing) return existing;

  const src = resolveAssetSrc(assetUri);
  const response = await fetch(src);
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  setMobileMediaUrl(photoId, url);
  return url;
}

function resolveAssetSrc(assetUri: string): string {
  if (assetUri.startsWith('blob:') || assetUri.startsWith('http')) return assetUri;
  const capacitor = window.Capacitor;
  if (capacitor?.convertFileSrc) return capacitor.convertFileSrc(assetUri);
  return assetUri;
}

async function renderThumbnailBlob(src: string, maxSize = 320): Promise<Blob> {
  const image = await loadImage(src);
  const scale = Math.min(1, maxSize / Math.max(image.width, image.height));
  const width = Math.max(1, Math.round(image.width * scale));
  const height = Math.max(1, Math.round(image.height * scale));
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('Thumbnail encode failed'))), 'image/jpeg', 0.82);
  });
}

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error(`Failed to load image: ${src}`));
    img.crossOrigin = 'anonymous';
    img.src = src;
  });
}

export async function loadImageData(src: string, width = 9, height = 8): Promise<Uint8ClampedArray> {
  const image = await loadImage(src);
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas unavailable');
  ctx.drawImage(image, 0, 0, width, height);
  return ctx.getImageData(0, 0, width, height).data;
}
