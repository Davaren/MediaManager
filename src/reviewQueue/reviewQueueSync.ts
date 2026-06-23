import type {
  ClusterProgressEvent,
  FaceReviewItem,
  ReviewDeltaEvent,
  TagReviewGroup,
  UnifiedReviewQueue,
} from '../shared/types';

export interface ReviewSyncDelta {
  faceRemovals?: string[];
  facePatches?: FaceReviewItem[];
  faceInserts?: FaceReviewItem[];
  tagRemovals?: string[];
  tagPatches?: TagReviewGroup[];
  stats?: UnifiedReviewQueue['stats'];
  badgeCount?: number;
  partial?: boolean;
  reset?: boolean;
  /** Full queue replacement on cold start / explicit refresh. */
  fullQueue?: UnifiedReviewQueue;
}

export interface ReviewSyncTombstones {
  faceClusterIds: Set<string>;
  tagIds: Set<string>;
}

export function createReviewSyncTombstones(): ReviewSyncTombstones {
  return { faceClusterIds: new Set(), tagIds: new Set() };
}

export function reviewItemCount(queue: Pick<UnifiedReviewQueue, 'faces' | 'tags'>): number {
  return queue.faces.length + queue.tags.length;
}

export function mergeFaceItemsInOrder(
  existing: FaceReviewItem[],
  incoming: FaceReviewItem[],
  removedIds: ReadonlySet<string>,
): FaceReviewItem[] {
  const kept = existing.filter((item) => !removedIds.has(item.id));
  if (incoming.length === 0) return kept;

  const byId = new Map(kept.map((item) => [item.id, item]));
  const order = kept.map((item) => item.id);
  for (const item of incoming) {
    if (removedIds.has(item.id)) continue;
    if (!byId.has(item.id)) order.push(item.id);
    byId.set(item.id, item);
  }
  return order.map((id) => byId.get(id)!);
}

function mergeTagsInOrder(
  existing: TagReviewGroup[],
  patches: TagReviewGroup[],
  removals: ReadonlySet<string>,
  inserts: TagReviewGroup[],
): TagReviewGroup[] {
  const patchByTag = new Map(patches.map((g) => [g.tag, g]));
  const kept: TagReviewGroup[] = [];
  const seen = new Set<string>();

  for (const group of existing) {
    if (removals.has(group.tag)) continue;
    const patched = patchByTag.get(group.tag);
    if (patched) {
      kept.push(patched);
      seen.add(group.tag);
    } else {
      kept.push(group);
      seen.add(group.tag);
    }
  }

  for (const group of inserts) {
    if (removals.has(group.tag) || seen.has(group.tag)) continue;
    kept.push(group);
    seen.add(group.tag);
  }

  return kept.filter((g) => g.photoCount > 0);
}

export function applyReviewSyncDelta(
  prev: UnifiedReviewQueue | null,
  delta: ReviewSyncDelta,
  tombstones: ReviewSyncTombstones,
): UnifiedReviewQueue | null {
  if (delta.fullQueue && (delta.reset || !prev)) {
    return delta.fullQueue;
  }

  if (!prev) {
    if (delta.fullQueue) return delta.fullQueue;
    const faces = [
      ...(delta.facePatches ?? []),
      ...(delta.faceInserts ?? []),
    ];
    const tags = [...(delta.tagPatches ?? [])];
    if (!faces.length && !tags.length && !delta.stats) return null;
    return {
      faces,
      tags,
      stats: delta.stats ?? {
        unassignedFaces: 0,
        suggestedMatches: 0,
        pendingTags: 0,
        placeholderCount: 0,
      },
      partial: delta.partial ?? false,
    };
  }

  const faceRemovalSet = new Set(delta.faceRemovals ?? []);
  const tagRemovalSet = new Set(delta.tagRemovals ?? []);

  for (const id of faceRemovalSet) tombstones.faceClusterIds.add(id);
  for (const id of tagRemovalSet) tombstones.tagIds.add(id);

  const effectiveFaceRemovals = new Set([
    ...faceRemovalSet,
    ...tombstones.faceClusterIds,
  ]);

  let faces = prev.faces.filter((item) => !effectiveFaceRemovals.has(item.id));

  const patchById = new Map((delta.facePatches ?? []).map((item) => [item.id, item]));
  faces = faces.map((item) => patchById.get(item.id) ?? item);

  const existingFaceIds = new Set(faces.map((item) => item.id));
  for (const item of delta.faceInserts ?? []) {
    if (effectiveFaceRemovals.has(item.id) || existingFaceIds.has(item.id)) continue;
    faces.push(item);
    existingFaceIds.add(item.id);
  }

  for (const item of delta.facePatches ?? []) {
    if (effectiveFaceRemovals.has(item.id) || existingFaceIds.has(item.id)) continue;
    faces.push(item);
    existingFaceIds.add(item.id);
  }

  const tags = mergeTagsInOrder(
    prev.tags,
    delta.tagPatches ?? [],
    tagRemovalSet,
    [],
  );

  const pendingTags = tags.reduce((sum, g) => sum + g.photoCount, 0);
  const suggestedMatches = faces.filter((f) => f.kind === 'suggested_match').length;

  return {
    faces,
    tags,
    stats: delta.stats ?? {
      ...prev.stats,
      suggestedMatches,
      pendingTags,
    },
    partial: delta.partial ?? prev.partial,
  };
}

export function mapReviewDeltaEvent(
  event: ReviewDeltaEvent,
  prev: UnifiedReviewQueue | null,
): ReviewSyncDelta {
  const prevFaceIds = new Set(prev?.faces.map((item) => item.id) ?? []);
  const facePatches: FaceReviewItem[] = [];
  const faceInserts: FaceReviewItem[] = [];
  const removedSet = new Set(event.removedIds);

  for (const item of event.faces) {
    if (removedSet.has(item.id)) continue;
    if (prevFaceIds.has(item.id)) facePatches.push(item);
    else faceInserts.push(item);
  }

  return {
    faceRemovals: event.removedIds,
    facePatches,
    faceInserts,
    tagRemovals: event.removedTagIds,
    tagPatches: event.tagPatches,
    stats: event.stats,
    badgeCount: event.badgeCount,
  };
}

export function mapClusterProgressEvent(
  event: ClusterProgressEvent,
  prev: UnifiedReviewQueue | null,
  tombstones: ReviewSyncTombstones,
): ReviewSyncDelta {
  const existingIds = new Set(prev?.faces.map((item) => item.id) ?? []);
  const facePatches: FaceReviewItem[] = [];
  const faceInserts: FaceReviewItem[] = [];

  for (const item of event.items) {
    if (tombstones.faceClusterIds.has(item.id)) continue;
    if (existingIds.has(item.id)) facePatches.push(item);
    else faceInserts.push(item);
  }

  const suggestedMatches = [...(prev?.faces ?? []), ...event.items].filter(
    (f, i, arr) => arr.findIndex((x) => x.id === f.id) === i && f.kind === 'suggested_match',
  ).length;

  return {
    facePatches,
    faceInserts,
    tagPatches: event.tags,
    partial: event.partial,
    stats: prev
      ? {
          ...prev.stats,
          suggestedMatches,
          pendingTags: event.tags.reduce((sum, g) => sum + g.photoCount, 0),
        }
      : {
          unassignedFaces: event.progress.total,
          suggestedMatches,
          pendingTags: event.tags.reduce((sum, g) => sum + g.photoCount, 0),
          placeholderCount: 0,
        },
  };
}

export function mapTagReviewChange(
  tag: string,
  affectedPhotoIds: string[] | undefined,
  prev: UnifiedReviewQueue | null,
): ReviewSyncDelta | null {
  if (!prev) return null;
  const group = prev.tags.find((g) => g.tag === tag);
  if (!group) return null;

  if (!affectedPhotoIds) {
    return {
      tagRemovals: [tag],
      stats: {
        ...prev.stats,
        pendingTags: prev.stats.pendingTags - group.photoCount,
      },
    };
  }

  const photoIds = group.photoIds.filter((id) => !affectedPhotoIds.includes(id));
  if (photoIds.length === 0) {
    return {
      tagRemovals: [tag],
      stats: {
        ...prev.stats,
        pendingTags: prev.stats.pendingTags - group.photoCount,
      },
    };
  }

  return {
    tagPatches: [
      {
        ...group,
        photoIds,
        photoCount: photoIds.length,
      },
    ],
    stats: {
      ...prev.stats,
      pendingTags: prev.stats.pendingTags - affectedPhotoIds.length,
    },
  };
}

export function mapFullQueueToDelta(queue: UnifiedReviewQueue): ReviewSyncDelta {
  return {
    fullQueue: queue,
    partial: queue.partial,
    badgeCount: reviewItemCount(queue),
    reset: false,
  };
}

export function shouldIgnoreReviewSyncDelta(
  delta: ReviewSyncDelta,
  tombstones: ReviewSyncTombstones,
): boolean {
  const faceRemovals = delta.faceRemovals ?? [];
  if (
    faceRemovals.length > 0 &&
    faceRemovals.every((id) => tombstones.faceClusterIds.has(id))
  ) {
    const hasNewInserts = (delta.faceInserts?.length ?? 0) > 0;
    const hasTagChanges =
      (delta.tagRemovals?.length ?? 0) > 0 ||
      (delta.tagPatches?.length ?? 0) > 0;
    const hasReset = delta.reset === true || delta.fullQueue != null;
    return !hasNewInserts && !hasTagChanges && !hasReset;
  }
  return false;
}

export function reviewSyncDebounceMs(delta: ReviewSyncDelta): number {
  if ((delta.faceRemovals?.length ?? 0) > 0 || (delta.tagRemovals?.length ?? 0) > 0) {
    return 0;
  }
  if ((delta.faceInserts?.length ?? 0) > 0) return 1500;
  return 400;
}

/** @deprecated Use applyReviewSyncDelta via mapReviewDeltaEvent */
export function mergeReviewDeltaIntoQueue(
  prev: UnifiedReviewQueue | null,
  delta: ReviewDeltaEvent,
): UnifiedReviewQueue {
  const tombstones = createReviewSyncTombstones();
  return applyReviewSyncDelta(prev, mapReviewDeltaEvent(delta, prev), tombstones)!;
}
