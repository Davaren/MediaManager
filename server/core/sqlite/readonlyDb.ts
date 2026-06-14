import * as fs from 'fs';
import type Database from 'better-sqlite3';
import initSqlJs, { type Database as SqlJsDatabase, type Statement as SqlJsStatement } from 'sql.js';

export type ReadonlyDb = Pick<Database.Database, 'prepare' | 'close'>;

let sqlJsModule: Awaited<ReturnType<typeof initSqlJs>> | null = null;
let useSqlJs: boolean | null = null;

function tryBetterSqlite(): typeof Database | null {
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    return require('better-sqlite3') as typeof Database;
  } catch {
    return null;
  }
}

export async function initReadonlySqliteBackend(): Promise<void> {
  if (useSqlJs !== null) return;
  // Electron's ABI differs from system Node; better-sqlite3 native bindings are unreliable here.
  useSqlJs = !!process.versions.electron;
  if (useSqlJs) {
    sqlJsModule = await initSqlJs({
      locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
    });
  }
}

class SqlJsPreparedStatement {
  constructor(private readonly stmt: SqlJsStatement) {}

  all(...params: unknown[]): Record<string, unknown>[] {
    if (params.length > 0) this.stmt.bind(params);
    const rows: Record<string, unknown>[] = [];
    while (this.stmt.step()) {
      rows.push(this.stmt.getAsObject());
    }
    this.stmt.reset();
    return rows;
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    return this.all(...params)[0];
  }
}

class SqlJsReadonlyDb implements ReadonlyDb {
  private readonly db: SqlJsDatabase;

  constructor(source: string | Buffer) {
    if (!sqlJsModule) throw new Error('sql.js backend not initialized');
    const bytes = typeof source === 'string' ? fs.readFileSync(source) : source;
    this.db = new sqlJsModule.Database(bytes);
  }

  prepare(sql: string): SqlJsPreparedStatement {
    return new SqlJsPreparedStatement(this.db.prepare(sql));
  }

  close(): void {
    this.db.close();
  }
}

function openReadonlyDb(source: string | Buffer): ReadonlyDb {
  if (useSqlJs === null) {
    useSqlJs = !!process.versions.electron;
  }
  if (useSqlJs) {
    if (!sqlJsModule) {
      throw new Error('sql.js backend not initialized — call initReadonlySqliteBackend() first');
    }
    return new SqlJsReadonlyDb(source);
  }
  const BetterSqlite = tryBetterSqlite();
  if (!BetterSqlite) throw new Error('better-sqlite3 unavailable');
  return typeof source === 'string'
    ? new BetterSqlite(source, { readonly: true })
    : new BetterSqlite(source);
}

export function openReadonlyDatabase(filePath: string): ReadonlyDb {
  return openReadonlyDb(filePath);
}

export function openReadonlyDatabaseFromBuffer(buf: Buffer): ReadonlyDb {
  return openReadonlyDb(buf);
}
