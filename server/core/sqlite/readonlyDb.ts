import * as fs from 'fs';
import type Database from 'better-sqlite3';
import initSqlJs, { type Database as SqlJsDatabase, type Statement as SqlJsStatement } from 'sql.js';
import { bootMark, bootTimed } from '../../../src/shared/bootLog';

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

function canUseBetterSqlite(): boolean {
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

export async function initReadonlySqliteBackend(): Promise<void> {
  if (useSqlJs !== null) return;
  await bootTimed('sqlite:readonly-init', async () => {
    useSqlJs = !canUseBetterSqlite();
    if (useSqlJs) {
      console.warn(
        '[PhotoManager] better-sqlite3 unavailable for readonly DB — using sql.js. Run: npx electron-rebuild -f -w better-sqlite3',
      );
      sqlJsModule = await initSqlJs({
        locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
      });
    }
    bootMark('sqlite:readonly-init:backend', {
      backend: useSqlJs ? 'sql.js' : 'better-sqlite3',
    });
  });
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
    useSqlJs = !canUseBetterSqlite();
  }
  if (useSqlJs) {
    if (!sqlJsModule) {
      throw new Error('sql.js backend not initialized — call initReadonlySqliteBackend() first');
    }
    return new SqlJsReadonlyDb(source);
  }
  const BetterSqlite = tryBetterSqlite();
  if (!BetterSqlite) throw new Error('better-sqlite3 unavailable');
  const db =
    typeof source === 'string'
      ? new BetterSqlite(source, { readonly: true })
      : new BetterSqlite(source);
  db.pragma('busy_timeout = 5000');
  return db;
}

export function openReadonlyDatabase(filePath: string): ReadonlyDb {
  return openReadonlyDb(filePath);
}

export function openReadonlyDatabaseFromBuffer(buf: Buffer): ReadonlyDb {
  return openReadonlyDb(buf);
}
