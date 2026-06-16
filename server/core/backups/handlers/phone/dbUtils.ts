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

export { iosAssetDateToMs } from '../../../../../src/shared/photoDate';
