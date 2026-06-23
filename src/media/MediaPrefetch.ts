import { mediaMotionUrl, mediaUrl } from '../mediaUrls';

const MAX_PREFETCH_BYTES = 32 * 1024 * 1024;

interface CacheEntry {
  url: string;
  bytes: number;
  lastUsed: number;
}

const cache = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<string>>();

function cacheKey(photoId: string): string {
  return photoId;
}

function totalBytes(): number {
  let total = 0;
  for (const entry of cache.values()) total += entry.bytes;
  return total;
}

function evictIfNeeded(): void {
  let total = totalBytes();
  if (total <= MAX_PREFETCH_BYTES) return;
  const entries = [...cache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
  for (const [key, entry] of entries) {
    if (total <= MAX_PREFETCH_BYTES * 0.8) break;
    if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    cache.delete(key);
    total -= entry.bytes;
  }
}

function touch(key: string): void {
  const entry = cache.get(key);
  if (entry) entry.lastUsed = Date.now();
}

export function getPrefetchedMediaUrl(photoId: string): string | undefined {
  const key = cacheKey(photoId);
  touch(key);
  return cache.get(key)?.url;
}

export async function prefetchMedia(photoId: string, priority: 'low' | 'high' = 'low'): Promise<string> {
  const key = cacheKey(photoId);
  const hit = cache.get(key);
  if (hit) {
    touch(key);
    return hit.url;
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const url = mediaUrl(photoId);
    const response = await fetch(url, {
      priority: priority === 'high' ? 'high' : 'low',
    } as RequestInit);
    if (!response.ok) throw new Error(`Media prefetch failed: ${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const prev = cache.get(key);
    if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
    cache.set(key, { url: objectUrl, bytes: blob.size, lastUsed: Date.now() });
    evictIfNeeded();
    inFlight.delete(key);
    return objectUrl;
  })();

  inFlight.set(key, promise);
  return promise;
}

export async function prefetchMotionMedia(photoId: string, priority: 'low' | 'high' = 'low'): Promise<string> {
  const key = `motion:${photoId}`;
  const hit = cache.get(key);
  if (hit) {
    touch(key);
    return hit.url;
  }

  const pending = inFlight.get(key);
  if (pending) return pending;

  const promise = (async () => {
    const url = mediaMotionUrl(photoId);
    const response = await fetch(url, {
      priority: priority === 'high' ? 'high' : 'low',
    } as RequestInit);
    if (!response.ok) throw new Error(`Motion prefetch failed: ${response.status}`);
    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);
    const prev = cache.get(key);
    if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
    cache.set(key, { url: objectUrl, bytes: blob.size, lastUsed: Date.now() });
    evictIfNeeded();
    inFlight.delete(key);
    return objectUrl;
  })();

  inFlight.set(key, promise);
  return promise;
}

export function prefetchMediaRange(
  photoIds: string[],
  centerIndex: number,
  radius = 3,
  getPhoto?: (id: string) => { isLivePhoto?: boolean; livePhotoCompanionId?: string } | undefined,
): void {
  const start = Math.max(0, centerIndex - radius);
  const end = Math.min(photoIds.length, centerIndex + radius + 1);
  for (let i = start; i < end; i++) {
    const id = photoIds[i];
    if (!id || id === photoIds[centerIndex]) continue;
    void prefetchMedia(id, 'low').catch(() => {});
    const photo = getPhoto?.(id);
    if (photo?.livePhotoCompanionId) {
      void prefetchMedia(photo.livePhotoCompanionId, 'low').catch(() => {});
    } else if (photo?.isLivePhoto) {
      void prefetchMotionMedia(id, 'low').catch(() => {});
    }
  }
  const current = photoIds[centerIndex];
  if (current) {
    void prefetchMedia(current, 'high').catch(() => {});
    const photo = getPhoto?.(current);
    if (photo?.livePhotoCompanionId) {
      void prefetchMedia(photo.livePhotoCompanionId, 'high').catch(() => {});
    } else if (photo?.isLivePhoto) {
      void prefetchMotionMedia(current, 'high').catch(() => {});
    }
  }
}

export function clearMediaPrefetchCache(): void {
  for (const entry of cache.values()) {
    if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
  }
  cache.clear();
  inFlight.clear();
}

export function evictMediaPrefetch(photoId: string): void {
  const entry = cache.get(photoId);
  if (entry?.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
  cache.delete(photoId);
  inFlight.delete(photoId);
}

export function getMediaPrefetchStats(): { entryCount: number; bytes: number } {
  return { entryCount: cache.size, bytes: totalBytes() };
}
