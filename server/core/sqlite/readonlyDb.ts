import * as fs from 'fs';
import type Database from 'better-sqlite3';
import { type Database as SqlJsDatabase, type Statement as SqlJsStatement } from 'sql.js';
import {
  ensureSqliteBackend,
  getSqlJsModule,
  resolveUseSqlJs,
  tryBetterSqlite,
} from './sqliteBackend';

export type ReadonlyDb = Pick<Database.Database, 'prepare' | 'close'>;

export async function initReadonlySqliteBackend(): Promise<void> {
  await ensureSqliteBackend(
    '[PhotoManager] better-sqlite3 unavailable for readonly DB — using sql.js. Run: npx electron-rebuild -f -w better-sqlite3',
  );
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
    const sqlJsModule = getSqlJsModule();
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
  if (resolveUseSqlJs()) {
    if (!getSqlJsModule()) {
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
