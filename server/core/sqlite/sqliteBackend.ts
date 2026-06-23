import initSqlJs from 'sql.js';
import type Database from 'better-sqlite3';

export type SqlJsModule = Awaited<ReturnType<typeof initSqlJs>>;

let sqlJsModule: SqlJsModule | null = null;
let useSqlJs: boolean | null = null;

/** Loads the native better-sqlite3 binding, or null when it cannot be required. */
export function tryBetterSqlite(): typeof Database | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('better-sqlite3') as typeof Database;
  } catch {
    return null;
  }
}

/** True when better-sqlite3 can be required and opened (native binding is healthy). */
export function canUseBetterSqlite(): boolean {
  const BetterSqlite = tryBetterSqlite();
  if (!BetterSqlite) return false;
  try {
    const probe = new BetterSqlite(':memory:');
    probe.close();
    return true;
  } catch {
    return false;
  }
}

/**
 * Resolves (and caches) whether we must fall back to sql.js. Synchronous and shared by the
 * readonly/writable adapters, so both always agree on the active backend.
 */
export function resolveUseSqlJs(): boolean {
  if (useSqlJs === null) {
    useSqlJs = !canUseBetterSqlite();
  }
  return useSqlJs;
}

/** True once the backend has been resolved to the sql.js (WASM) fallback. */
export function sqliteUsesSqlJs(): boolean {
  return useSqlJs === true;
}

/** Returns the loaded sql.js module, or null when better-sqlite3 is in use / not yet initialized. */
export function getSqlJsModule(): SqlJsModule | null {
  return sqlJsModule;
}

/**
 * Initializes the shared SQLite backend: decides better-sqlite3 vs sql.js and, when falling
 * back, loads the sql.js WASM module. Idempotent — the first caller wins, later calls are no-ops.
 */
export async function ensureSqliteBackend(fallbackWarning?: string): Promise<void> {
  if (useSqlJs !== null) return;
  useSqlJs = !canUseBetterSqlite();
  if (useSqlJs) {
    if (fallbackWarning) console.warn(fallbackWarning);
    sqlJsModule = await initSqlJs({
      locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
    });
  }
}
