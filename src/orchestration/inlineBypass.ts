import { ensureBypassKeys } from './bypass';

/** Subscriber bypass ids checked inline (not via bus subscribers). */
export const ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS = [
  {
    id: 'libraryGridDelta',
    label: 'Library grid delta',
    description: 'Apply catalog sync patch to the library grid store',
  },
  {
    id: 'gridBootstrap',
    label: 'Grid bootstrap',
    description: 'Patchable store cold bootstrap and refresh-bootstrap',
  },
  {
    id: 'gridWindowFetch',
    label: 'Grid window fetch',
    description: 'Lazy page fetch in the patchable grid store',
  },
  {
    id: 'gridEviction',
    label: 'Grid eviction',
    description: 'Evict grid cells outside the scroll viewport',
  },
] as const;

export type OrchestrationInlineBypassId =
  (typeof ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS)[number]['id'];

export function registerInlineBypassSubscribers(): void {
  ensureBypassKeys(
    ORCHESTRATION_INLINE_BYPASS_SUBSCRIBERS.map((entry) => entry.id),
    'sub',
  );
}
