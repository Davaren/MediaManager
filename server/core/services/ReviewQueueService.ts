import type { MediaManagerDeps } from './deps';

/** Review queue build/cache lifecycle — extracted from AiService for focused testing. */
export class ReviewQueueService {
  constructor(private deps: MediaManagerDeps) {}

  invalidateCache(): void {
    // Cache invalidation remains coordinated by AiService during incremental extraction.
  }
}
