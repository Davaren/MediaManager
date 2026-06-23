import type { ReadonlyDb } from '../../../sqlite/readonlyDb';
import type Database from 'better-sqlite3';
import { coreDataDateToMs as sharedCoreDataDateToMs } from '../../../../../src/shared/photoDate';

export type PhoneDb = ReadonlyDb | Database.Database;

export function tableExists(db: PhoneDb, name: string): boolean {
  const row = db
    .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
    .get(name);
  return !!row;
}

export function columnExists(db: PhoneDb, table: string, column: string): boolean {
  const rows = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string }[];
  return rows.some((r) => r.name === column);
}

export function filterBySearch<T extends { title?: string; preview?: string }>(
  rows: T[],
  search: string | undefined,
  extra?: (row: T) => string | undefined,
): T[] {
  if (!search?.trim()) return rows;
  const q = search.trim().toLowerCase();
  return rows.filter((r) => {
    const hay = [r.title ?? '', r.preview ?? '', extra?.(r) ?? ''].join(' ').toLowerCase();
    return hay.includes(q);
  });
}

export function coreDataDateToMs(raw: number | null | undefined): number | undefined {
  return sharedCoreDataDateToMs(raw);
}

// SQLite caps host variables at 999; stay well under it for batched IN (...) queries.
const SQL_IN_CHUNK = 500;

/**
 * Fetch child rows for many parent ids in chunked `IN (...)` queries and group them
 * by a key column, replacing per-parent N+1 lookups with a fixed number of queries.
 * `buildSql` receives the `?,?,…` placeholder string for the current chunk.
 */
export function fetchGroupedByKey<R extends Record<string, unknown>>(
  db: PhoneDb,
  ids: ReadonlyArray<number | string>,
  buildSql: (placeholders: string) => string,
  keyColumn: keyof R & string,
  chunkSize = SQL_IN_CHUNK,
): Map<number | string, R[]> {
  const grouped = new Map<number | string, R[]>();
  if (ids.length === 0) return grouped;
  const unique = [...new Set(ids)];
  for (let i = 0; i < unique.length; i += chunkSize) {
    const slice = unique.slice(i, i + chunkSize);
    const placeholders = slice.map(() => '?').join(',');
    const rows = db.prepare(buildSql(placeholders)).all(...slice) as R[];
    for (const row of rows) {
      const key = row[keyColumn] as number | string;
      const list = grouped.get(key);
      if (list) list.push(row);
      else grouped.set(key, [row]);
    }
  }
  return grouped;
}

export { iosAssetDateToMs } from '../../../../../src/shared/photoDate';
