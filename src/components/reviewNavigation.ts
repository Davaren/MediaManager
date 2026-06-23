import type { FaceReviewItem, ReviewDeltaEvent, UnifiedReviewQueue } from '../shared/types';

export type ReviewIndexOptions = {
  trackedId: string | null;
  preferredIndex: number;
  advanceFromId: string | null;
  filterChanged: boolean;
};

/** Apply an assignment delta while preserving queue order and build state. */
export function mergeReviewDeltaIntoQueue(
  prev: UnifiedReviewQueue | null,
  delta: ReviewDeltaEvent,
): UnifiedReviewQueue {
  if (!prev) {
    return {
      faces: delta.faces,
      tags: [],
      stats: delta.stats,
      partial: false,
    };
  }

  const removedSet = new Set(delta.removedIds);
  const deltaById = new Map(delta.faces.map((item) => [item.id, item]));
  const nextFaces: FaceReviewItem[] = [];
  const seen = new Set<string>();

  for (const item of prev.faces) {
    if (removedSet.has(item.id)) continue;
    const updated = deltaById.get(item.id);
    nextFaces.push(updated ?? item);
    seen.add(item.id);
  }

  for (const item of delta.faces) {
    if (removedSet.has(item.id) || seen.has(item.id)) continue;
    nextFaces.push(item);
    seen.add(item.id);
  }

  return {
    ...prev,
    faces: nextFaces,
    stats: delta.stats,
  };
}

/** Wait to resolve navigation until the assigned cluster is removed from the queue. */
export function shouldDeferAdvanceAfterAssign(
  list: { id: string }[],
  advanceFromId: string | null,
): boolean {
  return !!advanceFromId && list.some((item) => item.id === advanceFromId);
}

/** Resolve list index for face/tag review navigators. */
export function resolveReviewIndex<T extends { id: string }>(
  list: T[],
  options: ReviewIndexOptions,
): { index: number; trackedId: string | null } {
  const { trackedId, preferredIndex, advanceFromId, filterChanged } = options;

  if (list.length === 0) {
    return { index: 0, trackedId: null };
  }

  if (advanceFromId) {
    const assignedIdx = list.findIndex((item) => item.id === advanceFromId);
    if (assignedIdx >= 0) {
      const next = Math.min(assignedIdx + 1, list.length - 1);
      return { index: next, trackedId: list[next]?.id ?? null };
    }
    const clamped = Math.min(Math.max(0, preferredIndex), list.length - 1);
    return { index: clamped, trackedId: list[clamped]?.id ?? null };
  }

  if (trackedId) {
    const found = list.findIndex((item) => item.id === trackedId);
    if (found >= 0) {
      return { index: found, trackedId };
    }
    if (filterChanged) {
      return { index: 0, trackedId: list[0]?.id ?? null };
    }
  }

  const clamped = Math.min(Math.max(0, preferredIndex), list.length - 1);
  return { index: clamped, trackedId: list[clamped]?.id ?? null };
}

export type TagReviewIndexOptions = {
  trackedTag: string | null;
  preferredIndex: number;
  advanceFromTag: string | null;
};

export function tagGroupKey(tag: string): string {
  return tag;
}

/** Resolve list index for tag review by tag name. */
export function resolveTagReviewIndex(
  groups: { tag: string }[],
  options: TagReviewIndexOptions,
): { index: number; trackedTag: string | null } {
  const mapped = groups.map((g) => ({ id: g.tag }));
  const result = resolveReviewIndex(mapped, {
    trackedId: options.trackedTag,
    preferredIndex: options.preferredIndex,
    advanceFromId: options.advanceFromTag,
    filterChanged: false,
  });
  return { index: result.index, trackedTag: result.trackedId };
}

export function arraysEqual(a: readonly string[] | undefined, b: readonly string[] | undefined): boolean {
  if (a === b) return true;
  if (!a || !b) return !a && !b;
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
