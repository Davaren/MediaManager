import type { BackgroundTask } from './types';

type TaskPatch = Partial<BackgroundTask>;

export interface ProgressCoalescer {
  queue: (id: string, patch: TaskPatch) => void;
  flush: () => void;
  dispose: () => void;
}

/** Batch progress-only patches to one requestAnimationFrame flush (~60fps cap). */
export function createProgressCoalescer(
  applyPatches: (patches: Map<string, TaskPatch>) => void,
): ProgressCoalescer {
  let pending = new Map<string, TaskPatch>();
  let rafId: number | null = null;

  const flush = () => {
    if (rafId != null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
    if (pending.size === 0) return;
    const batch = pending;
    pending = new Map();
    applyPatches(batch);
  };

  const schedule = () => {
    if (rafId == null) {
      rafId = requestAnimationFrame(flush);
    }
  };

  return {
    queue(id, patch) {
      const existing = pending.get(id);
      pending.set(id, { ...existing, ...patch });
      schedule();
    },
    flush,
    dispose() {
      if (rafId != null) cancelAnimationFrame(rafId);
      rafId = null;
      pending.clear();
    },
  };
}

/** True when a patch changes task lifecycle and must not be deferred. */
export function isImmediateTaskPatch(patch: TaskPatch): boolean {
  return (
    patch.status !== undefined ||
    patch.result !== undefined ||
    patch.error !== undefined ||
    patch.dismissed !== undefined
  );
}
