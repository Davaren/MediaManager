import * as path from 'path';
import type { ReadonlyDb } from '../../sqlite/readonlyDb';
import type { LivePhotoPairPaths } from '../../livePhotoLink';
import { iosAssetDateToMs } from '../../../../src/shared/photoDate';
import { tableExists, columnExists } from '../handlers/phone/dbUtils';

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

function assetTableName(db: ReadonlyDb): string | null {
  if (tableExists(db, 'ZASSET')) return 'ZASSET';
  if (tableExists(db, 'ZGENERICASSET')) return 'ZGENERICASSET';
  return null;
}

/** Map normalized DCIM relative paths to capture date (Unix ms) from Photos.sqlite. */
export function queryIosAssetDateMap(db: ReadonlyDb): Map<string, number> {
  const table = assetTableName(db);
  if (!table) return new Map();
  if (!columnExists(db, table, 'ZDATECREATED')) return new Map();
  if (!columnExists(db, table, 'ZDIRECTORY') || !columnExists(db, table, 'ZFILENAME')) {
    return new Map();
  }

  const hasTrash = columnExists(db, table, 'ZTRASHEDSTATE');
  const rows = db
    .prepare(
      `SELECT ZDIRECTORY AS dir, ZFILENAME AS file, ZDATECREATED AS created
       FROM ${table}
       ${hasTrash ? 'WHERE ZTRASHEDSTATE = 0' : ''}`,
    )
    .all() as { dir?: string; file?: string; created?: number }[];

  const map = new Map<string, number>();
  for (const row of rows) {
    if (!row.dir || !row.file || row.created == null) continue;
    const dateMs = iosAssetDateToMs(row.created);
    if (dateMs === undefined) continue;
    map.set(dcimRelativePath(row.dir, row.file), dateMs);
  }
  return map;
}

/** Map normalized DCIM relative paths to GPS from Photos.sqlite. */
export function queryIosAssetGpsMap(db: ReadonlyDb): Map<string, { latitude: number; longitude: number }> {
  const table = assetTableName(db);
  if (!table) return new Map();
  if (!columnExists(db, table, 'ZLATITUDE') || !columnExists(db, table, 'ZLONGITUDE')) {
    return new Map();
  }
  if (!columnExists(db, table, 'ZDIRECTORY') || !columnExists(db, table, 'ZFILENAME')) {
    return new Map();
  }

  const hasTrash = columnExists(db, table, 'ZTRASHEDSTATE');
  const rows = db
    .prepare(
      `SELECT ZDIRECTORY AS dir, ZFILENAME AS file, ZLATITUDE AS lat, ZLONGITUDE AS lng
       FROM ${table}
       ${hasTrash ? 'WHERE ZTRASHEDSTATE = 0' : ''}`,
    )
    .all() as { dir?: string; file?: string; lat?: number; lng?: number }[];

  const map = new Map<string, { latitude: number; longitude: number }>();
  for (const row of rows) {
    if (!row.dir || !row.file || row.lat == null || row.lng == null) continue;
    if (!Number.isFinite(row.lat) || !Number.isFinite(row.lng)) continue;
    if (row.lat === 0 && row.lng === 0) continue;
    map.set(dcimRelativePath(row.dir, row.file), { latitude: row.lat, longitude: row.lng });
  }
  return map;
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
