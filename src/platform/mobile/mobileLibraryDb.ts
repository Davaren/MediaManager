import { CapacitorSQLite } from '@capacitor-community/sqlite';
import { MOBILE_LIBRARY_DB_NAME, MOBILE_LIBRARY_SCHEMA_SQL } from './mobileLibrarySchema';

let initialized = false;

export async function initMobileLibraryDb(): Promise<void> {
  if (initialized) return;
  try {
    await CapacitorSQLite.initWebStore();
  } catch {
    /* native */
  }
  await CapacitorSQLite.createConnection({
    database: MOBILE_LIBRARY_DB_NAME,
    encrypted: false,
    mode: 'no-encryption',
    version: 1,
  });
  await CapacitorSQLite.open({ database: MOBILE_LIBRARY_DB_NAME });
  await CapacitorSQLite.execute({
    database: MOBILE_LIBRARY_DB_NAME,
    statements: MOBILE_LIBRARY_SCHEMA_SQL,
  });
  initialized = true;
}

export async function mobileDbQuery(
  statement: string,
  values: unknown[] = [],
): Promise<Record<string, unknown>[]> {
  const result = await CapacitorSQLite.query({
    database: MOBILE_LIBRARY_DB_NAME,
    statement,
    values,
  });
  return (result.values ?? []) as Record<string, unknown>[];
}

export async function mobileDbRun(statement: string, values: unknown[] = []): Promise<void> {
  await CapacitorSQLite.run({
    database: MOBILE_LIBRARY_DB_NAME,
    statement,
    values,
  });
}

export async function getMobileCatalogMeta(key: string, fallback = 0): Promise<number> {
  const rows = await mobileDbQuery('SELECT value FROM catalog_meta WHERE key = ?', [key]);
  return rows[0] ? Number(rows[0].value) : fallback;
}

export async function setMobileCatalogMeta(key: string, value: number): Promise<void> {
  await mobileDbRun(
    `INSERT INTO catalog_meta (key, value) VALUES (?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
    [key, value],
  );
}

export async function saveMobileLibraryToStore(): Promise<void> {
  try {
    await CapacitorSQLite.saveToStore({ database: MOBILE_LIBRARY_DB_NAME });
  } catch {
    /* native persistence is automatic */
  }
}

export function resetMobileLibraryDbForTests(): void {
  initialized = false;
}
