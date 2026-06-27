import type { PhotosQueryOptions } from '../../../src/shared/types';
import { effectiveMediaKind } from '../../../src/shared/mediaKind';
import type { PhotoSummary } from '../../../src/shared/types';
import { getLibraryDb } from '../library/libraryDb';
import type { PlannerBuildDeps } from './queryPlanner';
import { resolveCandidateIds, materializeCandidates } from './queryPlanner';
import { tryBuildFilterWhere } from './sqlFilterWhere';
import type { NsfwResolvedPhotosQueryOptions } from '../../../src/shared/nsfwQueryPolicy';
function sortColumn(sort: PhotosQueryOptions['sort']): string {
  switch (sort) {
    case 'name':
      return 'p.name COLLATE NOCASE';
    case 'rating-desc':
      return 'COALESCE(p.rating, 0) DESC, p.capture_taken_ms DESC NULLS LAST';
    case 'date-asc':
      return 'p.capture_taken_ms ASC NULLS LAST';
    case 'date-desc':
    default:
      return 'p.capture_taken_ms DESC NULLS LAST';
  }
}

function queryWithLegacyPlanner(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
  offset: number,
  limit: number,
): { ids: string[]; total: number } {  const candidateIds = resolveCandidateIds(options, deps);
  let ids = [...candidateIds];

  if (options.hideNsfw || options.nsfwOnly) {
    ids = materializeCandidates(candidateIds, options, deps).map((r) => r.id);
  }

  if (ids.length === 0) return { ids: [], total: 0 };

  const orderBy = sortColumn(options.sort);
  const placeholders = ids.map(() => '?').join(',');
  const rows = getLibraryDb()
    .prepare(`SELECT p.id FROM photos p WHERE p.id IN (${placeholders}) ORDER BY ${orderBy}`)
    .all(...ids) as Array<{ id: string }>;
  const sorted = rows.map((r) => String(r.id));
  return {
    ids: sorted.slice(offset, offset + limit),
    total: sorted.length,
  };
}

function legacyCount(options: NsfwResolvedPhotosQueryOptions, deps: PlannerBuildDeps): number {  const candidateIds = resolveCandidateIds(options, deps);
  if (!options.hideNsfw && !options.nsfwOnly) return candidateIds.size;
  return materializeCandidates(candidateIds, options, deps).length;
}

export function queryPhotoIdsPage(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
  offset: number,
  limit: number,
): { ids: string[]; total: number } {  const where = tryBuildFilterWhere(options, deps);
  if (where.fallback) {
    return queryWithLegacyPlanner(options, deps, offset, limit);
  }

  const orderBy = sortColumn(options.sort);
  const { sql, params } = where;

  const totalRow = getLibraryDb()
    .prepare(`SELECT COUNT(*) AS c FROM photos p WHERE ${sql}`)
    .get(...params) as { c: number };

  const rows = getLibraryDb()
    .prepare(`SELECT p.id FROM photos p WHERE ${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`)
    .all(...params, limit, offset) as Array<{ id: string }>;

  return {
    ids: rows.map((r) => String(r.id)),
    total: Number(totalRow.c),
  };
}

export function queryPhotoIdsCount(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
): number {  const where = tryBuildFilterWhere(options, deps);
  if (where.fallback) return legacyCount(options, deps);

  const row = getLibraryDb()
    .prepare(`SELECT COUNT(*) AS c FROM photos p WHERE ${where.sql}`)
    .get(...where.params) as { c: number };
  return Number(row.c);
}

/** Flat index under current filter/sort for each photo id (0-based). */
export function queryPhotoFlatIndices(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
  photoIds: string[],
): Record<string, number> {  if (photoIds.length === 0) return {};

  const where = tryBuildFilterWhere(options, deps);
  const orderBy = sortColumn(options.sort);

  if (where.fallback) {
    const candidateIds = resolveCandidateIds(options, deps);
    let ids = [...candidateIds];
    if (options.hideNsfw || options.nsfwOnly) {
      ids = materializeCandidates(candidateIds, options, deps).map((r) => r.id);
    }
    const idSet = new Set(photoIds);
    const orderMap = new Map<string, number>();
    ids.forEach((id, i) => {
      if (idSet.has(id)) orderMap.set(id, i);
    });
    return Object.fromEntries([...orderMap.entries()]);
  }

  const placeholders = photoIds.map(() => '?').join(',');
  const { sql, params } = where;
  const rows = getLibraryDb()
    .prepare(
      `WITH ranked AS (
        SELECT p.id, ROW_NUMBER() OVER (ORDER BY ${orderBy}) - 1 AS flat_index
        FROM photos p WHERE ${sql}
      )
      SELECT id, flat_index FROM ranked WHERE id IN (${placeholders})`,
    )
    .all(...params, ...photoIds) as Array<{ id: string; flat_index: number }>;

  const indices: Record<string, number> = {};
  for (const row of rows) {
    indices[String(row.id)] = Number(row.flat_index);
  }
  return indices;
}

export function filterRecordKind(
  record: { kind: string; ext: string },
  kind: PhotosQueryOptions['kind'],
): boolean {
  if (!kind || kind === 'all') return true;
  const summary = { kind: record.kind, ext: record.ext } as PhotoSummary;
  return effectiveMediaKind(summary) === kind;
}
