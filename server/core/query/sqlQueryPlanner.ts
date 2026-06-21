import type { PhotosQueryOptions } from '../../../src/shared/types';
import { effectiveMediaKind } from '../../../src/shared/mediaKind';
import type { PhotoSummary } from '../../../src/shared/types';
import { getLibraryDb } from '../library/libraryDb';
import type { PlannerBuildDeps } from './queryPlanner';
import { resolveCandidateIds, materializeCandidates } from './queryPlanner';
import { tryBuildFilterWhere } from './sqlFilterWhere';

function sortColumn(sort: PhotosQueryOptions['sort']): string {
  switch (sort) {
    case 'name':
      return 'p.name COLLATE NOCASE';
    case 'rating-desc':
      return 'COALESCE(p.rating, 0) DESC, p.effective_date_taken_ms DESC';
    case 'date-asc':
      return 'p.effective_date_taken_ms ASC';
    case 'date-desc':
    default:
      return 'p.effective_date_taken_ms DESC';
  }
}

function queryWithLegacyPlanner(
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
  offset: number,
  limit: number,
): { ids: string[]; total: number } {
  const candidateIds = resolveCandidateIds(options, deps);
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

function legacyCount(options: PhotosQueryOptions, deps: PlannerBuildDeps): number {
  const candidateIds = resolveCandidateIds(options, deps);
  if (!options.hideNsfw && !options.nsfwOnly) return candidateIds.size;
  return materializeCandidates(candidateIds, options, deps).length;
}

export function queryPhotoIdsPage(
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
  offset: number,
  limit: number,
): { ids: string[]; total: number } {
  const where = tryBuildFilterWhere(options, deps);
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
  options: PhotosQueryOptions,
  deps: PlannerBuildDeps,
): number {
  const where = tryBuildFilterWhere(options, deps);
  if (where.fallback) return legacyCount(options, deps);

  const row = getLibraryDb()
    .prepare(`SELECT COUNT(*) AS c FROM photos p WHERE ${where.sql}`)
    .get(...where.params) as { c: number };
  return Number(row.c);
}

export function filterRecordKind(
  record: { kind: string; ext: string },
  kind: PhotosQueryOptions['kind'],
): boolean {
  if (!kind || kind === 'all') return true;
  const summary = { kind: record.kind, ext: record.ext } as PhotoSummary;
  return effectiveMediaKind(summary) === kind;
}
