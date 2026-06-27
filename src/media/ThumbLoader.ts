import { isMobile } from '../platform';
import { thumbUrl } from '../mediaUrls';

export type ThumbPriority = 'critical' | 'visible' | 'overscan' | 'prefetch';

const PRIORITY_RANK: Record<ThumbPriority, number> = {
  critical: 0,
  visible: 1,
  overscan: 2,
  prefetch: 3,
};

interface CacheEntry {
  url: string;
  bytes: number;
  lastUsed: number;
}

interface QueueItem {
  key: string;
  photoId: string;
  cacheVersion?: number;
  priority: ThumbPriority;
  resolve: (url: string) => void;
  reject: (err: Error) => void;
}

const DEFAULT_BYTE_BUDGET = isMobile() ? 48 * 1024 * 1024 : 192 * 1024 * 1024;
const MAX_CONCURRENCY = isMobile() ? 3 : 6;
/** Estimated size for desktop direct-URL cache entries (no blob copy). */
const ESTIMATED_THUMB_BYTES = 32 * 1024;
const SCROLL_IDLE_MS = 150;

class ThumbLoaderImpl {
  private cache = new Map<string, CacheEntry>();
  private queue: QueueItem[] = [];
  private active = 0;
  private byteBudget = DEFAULT_BYTE_BUDGET;
  private listeners = new Map<string, Set<(url: string) => void>>();
  private scrolling = false;
  private scrollIdleTimer: ReturnType<typeof setTimeout> | null = null;
  private notifyRaf: number | null = null;
  private pendingNotify = new Set<string>();

  private cacheKey(photoId: string, cacheVersion?: number): string {
    return cacheVersion !== undefined ? `${photoId}:${cacheVersion}` : photoId;
  }

  getCachedUrl(photoId: string, cacheVersion?: number): string | undefined {
    return this.cache.get(this.cacheKey(photoId, cacheVersion))?.url;
  }

  subscribe(photoId: string, cacheVersion: number | undefined, cb: (url: string) => void): () => void {
    const key = this.cacheKey(photoId, cacheVersion);
    let set = this.listeners.get(key);
    if (!set) {
      set = new Set();
      this.listeners.set(key, set);
    }
    set.add(cb);
    const cached = this.cache.get(key);
    if (cached) cb(cached.url);
    return () => {
      set!.delete(cb);
      if (set!.size === 0) this.listeners.delete(key);
    };
  }

  request(photoId: string, priority: ThumbPriority, cacheVersion?: number): Promise<string> {
    const key = this.cacheKey(photoId, cacheVersion);
    const hit = this.cache.get(key);
    if (hit) {
      hit.lastUsed = Date.now();
      return Promise.resolve(hit.url);
    }

    return new Promise((resolve, reject) => {
      const existing = this.queue.findIndex((q) => q.key === key);
      if (existing >= 0) {
        const item = this.queue[existing]!;
        if (PRIORITY_RANK[priority] < PRIORITY_RANK[item.priority]) {
          item.priority = priority;
          this.sortQueue();
        }
        const prevResolve = item.resolve;
        item.resolve = (url) => {
          prevResolve(url);
          resolve(url);
        };
        return;
      }
      this.queue.push({ key, photoId, cacheVersion, priority, resolve, reject });
      this.sortQueue();
      this.pump();
    });
  }

  cancel(photoId: string, cacheVersion?: number): void {
    const key = this.cacheKey(photoId, cacheVersion);
    this.queue = this.queue.filter((q) => q.key !== key);
  }

  /** Pause non-critical thumb loads while the library grid is scrolling. */
  notifyScrollActivity(): void {
    if (this.scrollIdleTimer !== null) clearTimeout(this.scrollIdleTimer);
    this.scrolling = true;
    this.scrollIdleTimer = setTimeout(() => {
      this.scrollIdleTimer = null;
      this.scrolling = false;
      this.pump();
    }, SCROLL_IDLE_MS);
  }

  /** Resume thumb loads immediately (e.g. when scroll scrubbing ends). */
  endScrollActivity(): void {
    if (this.scrollIdleTimer !== null) {
      clearTimeout(this.scrollIdleTimer);
      this.scrollIdleTimer = null;
    }
    if (!this.scrolling) return;
    this.scrolling = false;
    this.pump();
  }

  evictPhoto(photoId: string): void {
    for (const key of [...this.cache.keys()]) {
      if (key === photoId || key.startsWith(`${photoId}:`)) {
        const entry = this.cache.get(key);
        if (entry?.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
        this.cache.delete(key);
      }
    }
    this.queue = this.queue.filter((q) => q.photoId !== photoId);
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  }

  private shouldDeferLoad(priority: ThumbPriority): boolean {
    return this.scrolling && priority !== 'critical';
  }

  private pump(): void {
    while (this.active < MAX_CONCURRENCY && this.queue.length > 0) {
      const next = this.queue[0]!;
      if (this.shouldDeferLoad(next.priority)) break;
      const item = this.queue.shift()!;
      this.active++;
      void this.load(item).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private scheduleNotify(key: string): void {
    this.pendingNotify.add(key);
    if (this.notifyRaf !== null) return;
    this.notifyRaf = requestAnimationFrame(() => {
      this.notifyRaf = null;
      const keys = this.pendingNotify;
      this.pendingNotify = new Set();
      for (const notifyKey of keys) {
        const entry = this.cache.get(notifyKey);
        if (!entry) continue;
        const subs = this.listeners.get(notifyKey);
        if (subs) for (const cb of subs) cb(entry.url);
      }
    });
  }

  private async load(item: QueueItem): Promise<void> {
    try {
      const url = thumbUrl(item.photoId, item.cacheVersion);

      if (!isMobile()) {
        // Desktop: let <img> load via custom protocol / HTTP — avoids fetch+blob on the UI thread.
        this.store(item.key, url, ESTIMATED_THUMB_BYTES);
        item.resolve(url);
        this.scheduleNotify(item.key);
        return;
      }

      const response = await fetch(url);
      if (!response.ok) throw new Error(`Thumb fetch failed: ${response.status}`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      this.store(item.key, objectUrl, blob.size);
      item.resolve(objectUrl);
      this.scheduleNotify(item.key);
    } catch (e) {
      item.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  private store(key: string, url: string, bytes: number): void {
    const prev = this.cache.get(key);
    if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
    this.cache.set(key, { url, bytes, lastUsed: Date.now() });
    this.evictIfNeeded();
  }

  evictIfNeeded(): void {
    let total = 0;
    for (const entry of this.cache.values()) total += entry.bytes;
    if (total <= this.byteBudget) return;
    const entries = [...this.cache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [key, entry] of entries) {
      if (total <= this.byteBudget * 0.8) break;
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
      this.cache.delete(key);
      total -= entry.bytes;
    }
  }

  getStats(): { entryCount: number; bytes: number; byteBudget: number } {
    let bytes = 0;
    for (const entry of this.cache.values()) bytes += entry.bytes;
    return { entryCount: this.cache.size, bytes, byteBudget: this.byteBudget };
  }

  clear(): void {
    for (const entry of this.cache.values()) {
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    }
    this.cache.clear();
    this.queue = [];
  }
}

export const thumbLoader = new ThumbLoaderImpl();
