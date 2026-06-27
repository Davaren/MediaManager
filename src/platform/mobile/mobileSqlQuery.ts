import type { PhotosQueryOptions } from '../../shared/types';
import type { NsfwResolvedPhotosQueryOptions } from '../../shared/nsfwQueryPolicy';
import { mobileDbQuery } from './mobileLibraryDb';

type WhereResult = { sql: string; params: unknown[] };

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

function tagMatchMode(options: PhotosQueryOptions): 'any' | 'all' {
  return options.tagMatch ?? 'all';
}

function nsfwActiveClause(): { sql: string; params: unknown[] } {
  return {
    sql: `EXISTS (
      SELECT 1 FROM photo_analysis pa
      WHERE pa.photo_id = p.id
        AND pa.is_nsfw = 1
        AND pa.nsfw_dismissed = 0
    )`,
    params: [],
  };
}

function buildMobileFilterWhere(
  options: NsfwResolvedPhotosQueryOptions,
  activeLocationIds: string[],
): WhereResult {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const locationIds =
    options.locationIds?.length
      ? options.locationIds.filter((id) => activeLocationIds.includes(id))
      : activeLocationIds;

  if (locationIds.length > 0) {
    clauses.push(`p.location_id IN (${locationIds.map(() => '?').join(',')})`);
    params.push(...locationIds);
  } else {
    clauses.push('0');
  }

  if (options.photoIds?.length) {
    clauses.push(`p.id IN (${options.photoIds.map(() => '?').join(',')})`);
    params.push(...options.photoIds);
  }

  if (options.kind && options.kind !== 'all') {
    clauses.push('p.kind = ?');
    params.push(options.kind);
  }

  if (options.dateFromMs !== undefined) {
    clauses.push('p.capture_taken_ms IS NOT NULL AND p.capture_taken_ms >= ?');
    params.push(options.dateFromMs);
  }
  if (options.dateToMs !== undefined) {
    clauses.push('p.capture_taken_ms IS NOT NULL AND p.capture_taken_ms <= ?');
    params.push(options.dateToMs);
  }

  if (options.minRating !== undefined || options.maxRating !== undefined) {
    clauses.push('p.rating IS NOT NULL AND p.rating >= ? AND p.rating <= ?');
    params.push(options.minRating ?? 1, options.maxRating ?? 5);
  }

  if (options.tags?.length) {
    const lowered = options.tags.map((t) => t.toLowerCase());
    const placeholders = lowered.map(() => '?').join(',');
    if (tagMatchMode(options) === 'any') {
      clauses.push(`EXISTS (
        SELECT 1 FROM photo_tags pt
        WHERE pt.photo_id = p.id AND pt.tag IN (${placeholders}) COLLATE NOCASE
      )`);
      params.push(...lowered);
    } else {
      clauses.push(`p.id IN (
        SELECT photo_id FROM photo_tags
        WHERE tag IN (${placeholders}) COLLATE NOCASE
        GROUP BY photo_id HAVING COUNT(DISTINCT tag) = ?
      )`);
      params.push(...lowered, lowered.length);
    }
  }

  if (options.search?.trim()) {
    const tokens = options.search.trim().toLowerCase().split(/\s+/).filter((t) => t.length >= 2);
    if (tokens.length > 0) {
      const tokenClauses: string[] = [];
      for (const token of tokens) {
        tokenClauses.push(`(
          LOWER(p.name) LIKE ? ESCAPE '\\'
          OR EXISTS (
            SELECT 1 FROM photo_metadata pm
            WHERE pm.photo_id = p.id
              AND (LOWER(COALESCE(pm.caption, '')) LIKE ? ESCAPE '\\'
                OR LOWER(COALESCE(pm.notes, '')) LIKE ? ESCAPE '\\')
          )
          OR EXISTS (
            SELECT 1 FROM photo_tags pt
            WHERE pt.photo_id = p.id AND LOWER(pt.tag) LIKE ? ESCAPE '\\'
          )
        )`);
        const pattern = `%${token.replace(/[%_\\]/g, (c) => `\\${c}`)}%`;
        params.push(pattern, pattern, pattern, pattern);
      }
      clauses.push(tokenClauses.join(' AND '));
    }
  }

  if (options.nsfwOnly) {
    const part = nsfwActiveClause();
    clauses.push(part.sql);
    params.push(...part.params);
  }

  if (options.hideNsfw) {
    const part = nsfwActiveClause();
    clauses.push(`NOT (${part.sql})`);
    params.push(...part.params);
  }

  return { sql: clauses.join(' AND '), params };
}

export function mobileQueryNeedsFallback(options: NsfwResolvedPhotosQueryOptions): boolean {
  return Boolean(
    options.personIds?.length ||
      options.excludePersonIds?.length ||
      options.hasFaces ||
      options.hideNsfw ||
      options.nsfwOnly ||
      options.captionSearch?.trim() ||
      options.mappedPeopleCount !== undefined ||
      options.hasGeo !== undefined ||
      options.placeIds?.length ||
      options.placeSearch?.trim() ||
      options.geoBounds ||
      options.backupSource,
  );
}

export async function queryMobilePhotoIdsCount(
  options: NsfwResolvedPhotosQueryOptions,
  activeLocationIds: string[],
): Promise<number> {
  const { sql, params } = buildMobileFilterWhere(options, activeLocationIds);
  const rows = await mobileDbQuery(`SELECT COUNT(*) AS c FROM photos p WHERE ${sql}`, params);
  return Number(rows[0]?.c ?? 0);
}

export async function queryMobilePhotoIdsPage(
  options: NsfwResolvedPhotosQueryOptions,
  activeLocationIds: string[],
  offset: number,
  limit: number,
): Promise<{ ids: string[]; total: number }> {
  const { sql, params } = buildMobileFilterWhere(options, activeLocationIds);
  const totalRows = await mobileDbQuery(`SELECT COUNT(*) AS c FROM photos p WHERE ${sql}`, params);
  const total = Number(totalRows[0]?.c ?? 0);
  const orderBy = sortColumn(options.sort);
  const rows = await mobileDbQuery(
    `SELECT p.id FROM photos p WHERE ${sql} ORDER BY ${orderBy} LIMIT ? OFFSET ?`,
    [...params, limit, offset],
  );
  return {
    ids: rows.map((r) => String(r.id)),
    total,
  };
}

export async function getMobileLocationCounts(): Promise<{
  total: number;
  byLocation: Record<string, number>;
}> {
  const rows = await mobileDbQuery(
    'SELECT location_id, COUNT(*) AS c FROM photos GROUP BY location_id',
  );
  const byLocation: Record<string, number> = {};
  let total = 0;
  for (const row of rows) {
    const count = Number(row.c);
    byLocation[String(row.location_id)] = count;
    total += count;
  }
  return { total, byLocation };
}
