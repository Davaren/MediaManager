import type { GeoBounds, PhotosQueryOptions } from '../../../src/shared/types';
import { toFtsMatchQuery, tokenizeQuery } from '../../../src/shared/searchIndexCore';
import { getLibraryDb } from '../library/libraryDb';
import type { PersonMatchMode, TagMatchMode } from './queryFilterIndex';
import type { PlannerBuildDeps } from './queryPlanner';
import type { NsfwResolvedPhotosQueryOptions } from '../../../src/shared/nsfwQueryPolicy';

export type FilterWhereResult =
  | { sql: string; params: unknown[]; fallback: false }
  | { fallback: true };

function activeLocationIds(options: PhotosQueryOptions, deps: PlannerBuildDeps): string[] {
  return options.locationIds?.length
    ? options.locationIds.filter((id) => deps.activeLocationIds.has(id))
    : [...deps.activeLocationIds];
}

function personMatchMode(options: PhotosQueryOptions): PersonMatchMode {
  const ids = options.personIds ?? [];
  return options.personMatch ?? (ids.length > 1 ? 'all' : 'any');
}

function tagMatchMode(options: PhotosQueryOptions): TagMatchMode {
  return options.tagMatch ?? 'all';
}

/** Active NSFW flags from photo_analysis (not dismissed). */
function nsfwTaggedClause(): { sql: string; params: unknown[] } {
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

function personFilterClause(
  personIds: string[],
  personMatch: PersonMatchMode,
): { sql: string; params: unknown[] } {
  const placeholders = personIds.map(() => '?').join(',');
  if (personMatch === 'any') {
    return {
      sql: `EXISTS (
        SELECT 1 FROM faces f
        WHERE f.photo_id = p.id AND f.person_id IN (${placeholders})
      )`,
      params: [...personIds],
    };
  }
  return {
    sql: `p.id IN (
      SELECT photo_id FROM faces
      WHERE person_id IN (${placeholders})
      GROUP BY photo_id HAVING COUNT(DISTINCT person_id) = ?
    )`,
    params: [...personIds, personIds.length],
  };
}

function tagFilterClause(
  tags: string[],
  tagMatch: TagMatchMode,
): { sql: string; params: unknown[] } {
  const lowered = tags.map((t) => t.toLowerCase());
  const placeholders = lowered.map(() => '?').join(',');
  if (tagMatch === 'any') {
    return {
      sql: `EXISTS (
        SELECT 1 FROM photo_tags pt
        WHERE pt.photo_id = p.id AND pt.tag IN (${placeholders}) COLLATE NOCASE
      )`,
      params: [...lowered],
    };
  }
  return {
    sql: `p.id IN (
      SELECT photo_id FROM photo_tags
      WHERE tag IN (${placeholders}) COLLATE NOCASE
      GROUP BY photo_id HAVING COUNT(DISTINCT tag) = ?
    )`,
    params: [...lowered, lowered.length],
  };
}

function ftsPhotoClause(query: string): { sql: string; params: unknown[] } | null {
  const ftsQuery = toFtsMatchQuery(query);
  if (!ftsQuery) return null;
  return {
    sql: `p.id IN (SELECT photo_id FROM photo_search WHERE content MATCH ?)`,
    params: [ftsQuery],
  };
}

function captionLikeClause(query: string): { sql: string; params: unknown[] } | null {
  const tokens = tokenizeQuery(query);
  if (tokens.length === 0) return null;
  const parts: string[] = [];
  const params: unknown[] = [];
  for (const token of tokens) {
    parts.push(
      `(LOWER(COALESCE(pm.caption, '') || ' ' || COALESCE(pm.notes, '')) LIKE ? ESCAPE '\\')`,
    );
    params.push(`%${token.replace(/[%_\\]/g, (c) => `\\${c}`)}%`);
  }
  return {
    sql: `EXISTS (
      SELECT 1 FROM photo_metadata pm
      WHERE pm.photo_id = p.id AND ${parts.join(' AND ')}
    )`,
    params,
  };
}

function captionSearchClause(query: string, useFtsFallback: boolean): { sql: string; params: unknown[] } | 'fallback' | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const fts = ftsPhotoClause(trimmed);
  if (fts && !useFtsFallback) return fts;
  const like = captionLikeClause(trimmed);
  if (like) return like;
  return 'fallback';
}

function placeSearchClause(query: string): { sql: string; params: unknown[] } | null {
  const trimmed = query.trim();
  if (!trimmed) return null;
  const pattern = `%${trimmed.replace(/[%_]/g, '')}%`;
  return {
    sql: `EXISTS (
      SELECT 1 FROM geo_places g
      WHERE g.id = p.place_id
        AND (g.country LIKE ? COLLATE NOCASE
          OR g.locality LIKE ? COLLATE NOCASE
          OR g.display_name LIKE ? COLLATE NOCASE
          OR g.admin_area LIKE ? COLLATE NOCASE)
    )`,
    params: [pattern, pattern, pattern, pattern],
  };
}

function geoBoundsClause(bounds: GeoBounds): { sql: string; params: unknown[] } {
  return {
    sql: `p.gps_latitude IS NOT NULL AND p.gps_longitude IS NOT NULL
      AND p.gps_latitude <= ? AND p.gps_latitude >= ?
      AND p.gps_longitude >= ? AND p.gps_longitude <= ?`,
    params: [bounds.north, bounds.south, bounds.west, bounds.east],
  };
}

function appendClause(
  clauses: string[],
  params: unknown[],
  part: { sql: string; params: unknown[] } | null | 'fallback',
): 'fallback' | void {
  if (part === 'fallback') return 'fallback';
  if (!part) return;
  clauses.push(part.sql);
  params.push(...part.params);
}

/** Compose a single SQL WHERE for photos p, mirroring SqliteFilterIndex + base filters. */
export function buildFilterWhere(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
  ftsFallback = false,
): FilterWhereResult {
  const clauses: string[] = [];
  const params: unknown[] = [];

  const locationIds = activeLocationIds(options, deps);
  if (locationIds.length > 0) {
    clauses.push(`p.location_id IN (${locationIds.map(() => '?').join(',')})`);
    params.push(...locationIds);
  } else {
    clauses.push('0');
  }

  if (deps.hideLivePhotoCompanions) {
    clauses.push(`(p.live_photo_role IS NULL OR p.live_photo_role != 'companion')`);
    clauses.push(`NOT (
      p.kind = 'video'
      AND p.live_photo_companion_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM photos s
        WHERE s.id = p.live_photo_companion_id
        AND s.kind = 'photo'
      )
    )`);
  }

  if (options.photoIds?.length) {
    const placeholders = options.photoIds.map(() => '?').join(',');
    clauses.push(`p.id IN (${placeholders})`);
    params.push(...options.photoIds);
  }

  if (options.kind && options.kind !== 'all') {
    clauses.push('p.kind = ?');
    params.push(options.kind);
  }

  if (options.backupSource && options.backupSource !== 'all') {
    clauses.push(
      `EXISTS (SELECT 1 FROM photo_backup_refs b WHERE b.photo_id = p.id AND b.source = ?)`,
    );
    params.push(options.backupSource);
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

  if (options.hasGeo === true) {
    clauses.push('p.gps_latitude IS NOT NULL AND p.gps_longitude IS NOT NULL');
  } else if (options.hasGeo === false) {
    clauses.push('(p.gps_latitude IS NULL OR p.gps_longitude IS NULL)');
  }

  if (options.mappedPeopleCount !== undefined) {
    clauses.push('p.assigned_people_count = ?');
    params.push(options.mappedPeopleCount);
  }

  if (options.hasFaces) {
    clauses.push('EXISTS (SELECT 1 FROM faces f WHERE f.photo_id = p.id)');
  }

  if (options.personIds?.length) {
    const part = personFilterClause(options.personIds, personMatchMode(options));
    clauses.push(part.sql);
    params.push(...part.params);
  }

  if (options.excludePersonIds?.length) {
    const placeholders = options.excludePersonIds.map(() => '?').join(',');
    clauses.push(`NOT EXISTS (
      SELECT 1 FROM faces f
      WHERE f.photo_id = p.id AND f.person_id IN (${placeholders})
    )`);
    params.push(...options.excludePersonIds);
  }

  const captionOrTag =
    Boolean(options.captionSearch?.trim()) &&
    Boolean(options.tags?.length) &&
    options.captionTagOr;

  if (captionOrTag) {
    const captionPart = captionSearchClause(options.captionSearch!, ftsFallback);
    if (captionPart === 'fallback') return { fallback: true };
    const tagPart = tagFilterClause(options.tags!, tagMatchMode(options));
    const orParts: string[] = [];
    const orParams: unknown[] = [];
    if (captionPart) {
      orParts.push(captionPart.sql);
      orParams.push(...captionPart.params);
    }
    orParts.push(tagPart.sql);
    orParams.push(...tagPart.params);
    clauses.push(`(${orParts.join(' OR ')})`);
    params.push(...orParams);
  } else {
    if (options.tags?.length) {
      const part = tagFilterClause(options.tags, tagMatchMode(options));
      clauses.push(part.sql);
      params.push(...part.params);
    }
    if (options.captionSearch?.trim()) {
      const part = captionSearchClause(options.captionSearch, ftsFallback);
      if (part === 'fallback') return { fallback: true };
      if (part) {
        clauses.push(part.sql);
        params.push(...part.params);
      }
    }
  }

  if (options.nsfwOnly) {
    const part = nsfwTaggedClause();
    clauses.push(part.sql);
    params.push(...part.params);
  }

  if (options.hideNsfw) {
    const part = nsfwTaggedClause();
    clauses.push(`NOT (${part.sql})`);
    params.push(...part.params);
  }

  if (options.placeIds?.length) {
    const placeholders = options.placeIds.map(() => '?').join(',');
    clauses.push(`p.place_id IN (${placeholders})`);
    params.push(...options.placeIds);
  }

  if (options.placeSearch?.trim()) {
    const part = placeSearchClause(options.placeSearch);
    if (part) {
      clauses.push(part.sql);
      params.push(...part.params);
    }
  }

  if (options.geoBounds) {
    const part = geoBoundsClause(options.geoBounds);
    clauses.push(part.sql);
    params.push(...part.params);
  }

  if (options.search?.trim()) {
    if (ftsFallback) {
      const like = captionLikeClause(options.search);
      if (!like) return { fallback: true };
      clauses.push(like.sql);
      params.push(...like.params);
    } else {
      const fts = ftsPhotoClause(options.search);
      if (fts) {
        clauses.push(fts.sql);
        params.push(...fts.params);
      } else {
        const like = captionLikeClause(options.search);
        if (!like) return { fallback: true };
        clauses.push(like.sql);
        params.push(...like.params);
      }
    }
  }

  return { sql: clauses.join(' AND '), params, fallback: false };
}

/** Detect whether FTS caption/search is unavailable (triggers legacy planner fallback). */
export function tryBuildFilterWhere(
  options: NsfwResolvedPhotosQueryOptions,
  deps: PlannerBuildDeps,
): FilterWhereResult {
  let result = buildFilterWhere(options, deps, false);
  if (result.fallback) return result;
  if (!result.sql.includes('photo_search')) return result;

  try {
    getLibraryDb().prepare('SELECT photo_id FROM photo_search WHERE content MATCH ? LIMIT 1').get('test');
  } catch {
    result = buildFilterWhere(options, deps, true);
    if (result.fallback) return result;
  }
  return result;
}
