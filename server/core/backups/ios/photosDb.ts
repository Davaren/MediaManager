import * as path from 'path';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import type { LivePhotoPairPaths } from '../../livePhotoLink';

function tableExists(db: ReadonlyDb, name: string): boolean {
  const row = db
    .prepare("SELECT name FROM sqlite_master WHERE type='table' AND name=?")
    .get(name) as { name?: string } | undefined;
  return !!row?.name;
}

function columnExists(db: ReadonlyDb, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name?: string }[];
  return rows.some((r) => r.name === column);
}

function dcimRelativePath(directory: string, filename: string): string {
  const dir = directory.replace(/\\/g, '/').replace(/^\/+/, '');
  const file = filename.replace(/\\/g, '/');
  const joined = dir.endsWith('/') ? `${dir}${file}` : `${dir}/${file}`;
  return `media/dcim/${joined}`.replace(/\/+/g, '/');
}

function queryInternalResourcePairs(db: ReadonlyDb): LivePhotoPairPaths[] {
  if (!tableExists(db, 'ZASSET') || !tableExists(db, 'ZINTERNALRESOURCE')) return [];

  const hasType = columnExists(db, 'ZINTERNALRESOURCE', 'ZTYPE');
  const hasUti = columnExists(db, 'ZINTERNALRESOURCE', 'ZUNIFORMTYPEIDENTIFIER');
  const typeClause = hasType
    ? "AND (ir.ZTYPE = 'pVT' OR ir.ZTYPE = 'pVr')"
    : hasUti
      ? "AND ir.ZUNIFORMTYPEIDENTIFIER LIKE '%quicktime%'"
      : '';

  const rows = db
    .prepare(
      `SELECT a.ZDIRECTORY AS photoDir, a.ZFILENAME AS photoFile,
              ir.ZDIRECTORY AS videoDir, ir.ZFILENAME AS videoFile
       FROM ZASSET a
       JOIN ZINTERNALRESOURCE ir ON ir.ZASSET = a.Z_PK
       WHERE a.ZTRASHEDSTATE = 0
       ${typeClause}`,
    )
    .all() as {
    photoDir?: string;
    photoFile?: string;
    videoDir?: string;
    videoFile?: string;
  }[];

  const pairs: LivePhotoPairPaths[] = [];
  for (const row of rows) {
    if (!row.photoDir || !row.photoFile || !row.videoDir || !row.videoFile) continue;
    pairs.push({
      photoRelativePath: dcimRelativePath(row.photoDir, row.photoFile),
      videoRelativePath: dcimRelativePath(row.videoDir, row.videoFile),
    });
  }
  return pairs;
}

function queryVideoCpDurationPairs(db: ReadonlyDb): LivePhotoPairPaths[] {
  if (!tableExists(db, 'ZASSET')) return [];
  if (!columnExists(db, 'ZASSET', 'ZVIDEOCPDURATIONVALUE')) return [];

  const hasKind = columnExists(db, 'ZASSET', 'ZKIND');
  const kindClause = hasKind ? 'AND v.ZKIND = 2' : '';

  const rows = db
    .prepare(
      `SELECT p.ZDIRECTORY AS photoDir, p.ZFILENAME AS photoFile,
              v.ZDIRECTORY AS videoDir, v.ZFILENAME AS videoFile
       FROM ZASSET p
       JOIN ZASSET v ON v.ZMOMENT = p.ZMOMENT AND v.Z_PK != p.Z_PK
       WHERE p.ZTRASHEDSTATE = 0 AND v.ZTRASHEDSTATE = 0
       AND p.ZVIDEOCPDURATIONVALUE > 0
       ${kindClause}`,
    )
    .all() as {
    photoDir?: string;
    photoFile?: string;
    videoDir?: string;
    videoFile?: string;
  }[];

  const pairs: LivePhotoPairPaths[] = [];
  for (const row of rows) {
    if (!row.photoDir || !row.photoFile || !row.videoDir || !row.videoFile) continue;
    pairs.push({
      photoRelativePath: dcimRelativePath(row.photoDir, row.photoFile),
      videoRelativePath: dcimRelativePath(row.videoDir, row.videoFile),
    });
  }
  return pairs;
}

export function queryIosLivePhotoPairs(db: ReadonlyDb): LivePhotoPairPaths[] {
  const fromResources = queryInternalResourcePairs(db);
  if (fromResources.length > 0) return fromResources;
  return queryVideoCpDurationPairs(db);
}

export function resolvePhotosDbRelativePath(manifestRelativePath: string): string {
  return manifestRelativePath.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

export function matchIndexedPhotoByDcimPath(
  pathIndex: Map<string, string>,
  photoRelativePath: string,
): string | undefined {
  const normalized = resolvePhotosDbRelativePath(photoRelativePath);
  if (pathIndex.has(normalized)) return pathIndex.get(normalized);

  const basename = path.basename(normalized);
  for (const [key, id] of pathIndex) {
    if (key.endsWith(`/${basename}`) || key === basename) return id;
  }
  return undefined;
}

export function applyIosLivePhotoPairsFromDb(
  pathIndex: Map<string, string>,
  pairs: LivePhotoPairPaths[],
): LivePhotoPairPaths[] {
  const resolved: LivePhotoPairPaths[] = [];
  for (const pair of pairs) {
    const photoId = matchIndexedPhotoByDcimPath(pathIndex, pair.photoRelativePath);
    const videoId = matchIndexedPhotoByDcimPath(pathIndex, pair.videoRelativePath);
    if (!photoId || !videoId) continue;
    resolved.push(pair);
  }
  return resolved;
}
