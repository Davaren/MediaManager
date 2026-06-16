import { mediaUrl } from '../mediaUrls';

const cache = new Map<string, string>();
const inFlight = new Map<string, Promise<string>>();

function cacheKey(photoId: string): string {
  return photoId;
}

export function getPrefetchedMediaUrl(photoId: string): string | undefined {
  return cache.get(cacheKey(photoId));
}

export async function prefetchMedia(photoId: string, priority: 'low' | 'high' = 'low'): Promise<string> {
  const key = cacheKey(photoId);
  const hit = cache.get(key);
  if (hit) return hit;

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
    if (prev?.startsWith('blob:')) URL.revokeObjectURL(prev);
    cache.set(key, objectUrl);
    inFlight.delete(key);
    return objectUrl;
  })();

  inFlight.set(key, promise);
  return promise;
}

export function prefetchMediaRange(photoIds: string[], centerIndex: number, radius = 3): void {
  const start = Math.max(0, centerIndex - radius);
  const end = Math.min(photoIds.length, centerIndex + radius + 1);
  for (let i = start; i < end; i++) {
    const id = photoIds[i];
    if (!id || id === photoIds[centerIndex]) continue;
    void prefetchMedia(id, 'low').catch(() => {});
  }
  const current = photoIds[centerIndex];
  if (current) void prefetchMedia(current, 'high').catch(() => {});
}

export function clearMediaPrefetchCache(): void {
  for (const url of cache.values()) {
    if (url.startsWith('blob:')) URL.revokeObjectURL(url);
  }
  cache.clear();
  inFlight.clear();
}

export function getMediaPrefetchStats(): { entryCount: number } {
  return { entryCount: cache.size };
}
