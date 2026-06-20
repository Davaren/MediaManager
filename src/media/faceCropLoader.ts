import { isMobile } from '../platform';
import type { ThumbPriority } from './ThumbLoader';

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
  faceId: string;
  priority: ThumbPriority;
  resolve: (url: string) => void;
  reject: (err: Error) => void;
}

const DEFAULT_BYTE_BUDGET = isMobile() ? 12 * 1024 * 1024 : 48 * 1024 * 1024;
const MAX_CONCURRENCY = isMobile() ? 4 : 8;

class FaceCropLoaderImpl {
  private cache = new Map<string, CacheEntry>();
  private queue: QueueItem[] = [];
  private active = 0;
  private listeners = new Map<string, Set<(url: string) => void>>();

  getCachedUrl(faceId: string): string | undefined {
    return this.cache.get(faceId)?.url;
  }

  subscribe(faceId: string, cb: (url: string) => void): () => void {
    let set = this.listeners.get(faceId);
    if (!set) {
      set = new Set();
      this.listeners.set(faceId, set);
    }
    set.add(cb);
    const cached = this.cache.get(faceId);
    if (cached) cb(cached.url);
    return () => {
      set!.delete(cb);
      if (set!.size === 0) this.listeners.delete(faceId);
    };
  }

  request(faceId: string, priority: ThumbPriority): Promise<string> {
    const hit = this.cache.get(faceId);
    if (hit) {
      hit.lastUsed = Date.now();
      return Promise.resolve(hit.url);
    }

    return new Promise((resolve, reject) => {
      const existing = this.queue.findIndex((q) => q.faceId === faceId);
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
      this.queue.push({ faceId, priority, resolve, reject });
      this.sortQueue();
      this.pump();
    });
  }

  cancel(faceId: string): void {
    this.queue = this.queue.filter((q) => q.faceId !== faceId);
  }

  private sortQueue(): void {
    this.queue.sort((a, b) => PRIORITY_RANK[a.priority] - PRIORITY_RANK[b.priority]);
  }

  private async pump(): Promise<void> {
    while (this.active < MAX_CONCURRENCY && this.queue.length > 0) {
      const item = this.queue.shift()!;
      this.active++;
      void this.load(item).finally(() => {
        this.active--;
        this.pump();
      });
    }
  }

  private async load(item: QueueItem): Promise<void> {
    try {
      const { faceUrl } = await import('../mediaUrls');
      const url = faceUrl(item.faceId);
      const response = await fetch(url);
      if (!response.ok) throw new Error(`Face crop fetch failed: ${response.status}`);
      const blob = await response.blob();
      const objectUrl = URL.createObjectURL(blob);
      this.store(item.faceId, objectUrl, blob.size);
      item.resolve(objectUrl);
      const subs = this.listeners.get(item.faceId);
      if (subs) for (const cb of subs) cb(objectUrl);
    } catch (e) {
      item.reject(e instanceof Error ? e : new Error(String(e)));
    }
  }

  private store(faceId: string, url: string, bytes: number): void {
    const prev = this.cache.get(faceId);
    if (prev?.url.startsWith('blob:')) URL.revokeObjectURL(prev.url);
    this.cache.set(faceId, { url, bytes, lastUsed: Date.now() });
    this.evictIfNeeded();
  }

  private evictIfNeeded(): void {
    let total = 0;
    for (const entry of this.cache.values()) total += entry.bytes;
    if (total <= DEFAULT_BYTE_BUDGET) return;
    const entries = [...this.cache.entries()].sort((a, b) => a[1].lastUsed - b[1].lastUsed);
    for (const [faceId, entry] of entries) {
      if (total <= DEFAULT_BYTE_BUDGET * 0.8) break;
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
      this.cache.delete(faceId);
      total -= entry.bytes;
    }
  }

  clear(): void {
    for (const entry of this.cache.values()) {
      if (entry.url.startsWith('blob:')) URL.revokeObjectURL(entry.url);
    }
    this.cache.clear();
    this.queue = [];
  }
}

export const faceCropLoader = new FaceCropLoaderImpl();
