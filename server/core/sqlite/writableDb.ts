import * as fs from 'fs';
import * as path from 'path';
import type Database from 'better-sqlite3';
import initSqlJs, { type Database as SqlJsDatabase, type Statement as SqlJsStatement } from 'sql.js';
import { bootMark, bootTimed } from '../../../src/shared/bootLog';

export interface WritableStatement {
  run(...params: unknown[]): { changes: number };
  get(...params: unknown[]): Record<string, unknown> | undefined;
  all(...params: unknown[]): Record<string, unknown>[];
}

export interface WritableDb {
  exec(sql: string): void;
  prepare(sql: string): WritableStatement;
  transaction<T>(fn: () => T): T;
  checkpoint(): void;
  close(): void;
}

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

export async function initWritableSqliteBackend(): Promise<void> {
  if (useSqlJs !== null) return;
  await bootTimed('sqlite:writable-init', async () => {
    useSqlJs = !canUseBetterSqlite();
    if (useSqlJs) {
      console.warn(
        '[PhotoManager] better-sqlite3 unavailable — using sql.js (in-memory WASM). Large libraries may be slow or run out of memory. Run: npx electron-rebuild -f -w better-sqlite3',
      );
      sqlJsModule = await initSqlJs({
        locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
      });
    }
    bootMark('sqlite:writable-init:backend', {
      backend: useSqlJs ? 'sql.js' : 'better-sqlite3',
    });
  });
}

export function sqliteUsesSqlJs(): boolean {
  return useSqlJs === true;
}

class BetterSqliteWritableStatement implements WritableStatement {
  constructor(private readonly stmt: Database.Statement) {}

  run(...params: unknown[]): { changes: number } {
    const info = this.stmt.run(...params);
    return { changes: info.changes };
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    return this.stmt.get(...params) as Record<string, unknown> | undefined;
  }

  all(...params: unknown[]): Record<string, unknown>[] {
    return this.stmt.all(...params) as Record<string, unknown>[];
  }
}

class BetterSqliteWritableDb implements WritableDb {
  private readonly db: Database.Database;
  private transactionDepth = 0;

  constructor(filePath: string) {
    const BetterSqlite = tryBetterSqlite();
    if (!BetterSqlite) throw new Error('better-sqlite3 unavailable');
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    this.db = new BetterSqlite(filePath);
    this.db.pragma('busy_timeout = 5000');
    this.db.pragma('journal_mode = WAL');
    this.db.pragma('synchronous = NORMAL');
  }

  exec(sql: string): void {
    this.db.exec(sql);
  }

  prepare(sql: string): WritableStatement {
    return new BetterSqliteWritableStatement(this.db.prepare(sql));
  }

  transaction<T>(fn: () => T): T {
    this.transactionDepth++;
    try {
      return this.db.transaction(fn)();
    } finally {
      this.transactionDepth--;
    }
  }

  checkpoint(): void {
    if (this.transactionDepth > 0) return;
    // RESTART is safer under concurrent writers than TRUNCATE (avoids index/WAL edge cases).
    this.db.pragma('wal_checkpoint(RESTART)');
  }

  close(): void {
    this.db.close();
  }
}

class SqlJsWritableStatement implements WritableStatement {
  constructor(
    private readonly stmt: SqlJsStatement,
    private readonly db: SqlJsDatabase,
  ) {}

  run(...params: unknown[]): { changes: number } {
    if (params.length > 0) this.stmt.bind(params);
    this.stmt.step();
    const changes = this.db.getRowsModified();
    this.stmt.reset();
    return { changes };
  }

  get(...params: unknown[]): Record<string, unknown> | undefined {
    return this.all(...params)[0];
  }

  all(...params: unknown[]): Record<string, unknown>[] {
    if (params.length > 0) this.stmt.bind(params);
    const rows: Record<string, unknown>[] = [];
    while (this.stmt.step()) {
      rows.push(this.stmt.getAsObject());
    }
    this.stmt.reset();
    return rows;
  }
}

class SqlJsWritableDb implements WritableDb {
  private readonly db: SqlJsDatabase;
  private readonly filePath: string;
  private transactionDepth = 0;

  constructor(filePath: string) {
    if (!sqlJsModule) throw new Error('sql.js backend not initialized');
    this.filePath = filePath;
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    if (fs.existsSync(filePath)) {
      const bytes = fs.readFileSync(filePath);
      this.db = new sqlJsModule.Database(bytes);
    } else {
      this.db = new sqlJsModule.Database();
    }
    this.db.run('PRAGMA busy_timeout = 5000');
    this.db.run('PRAGMA journal_mode = WAL');
    this.db.run('PRAGMA synchronous = NORMAL');
  }

  exec(sql: string): void {
    this.db.run(sql);
  }

  prepare(sql: string): WritableStatement {
    return new SqlJsWritableStatement(this.db.prepare(sql), this.db);
  }

  transaction<T>(fn: () => T): T {
    this.transactionDepth++;
    this.db.run('BEGIN');
    try {
      const result = fn();
      this.db.run('COMMIT');
      return result;
    } catch (err) {
      this.db.run('ROLLBACK');
      throw err;
    } finally {
      this.transactionDepth--;
    }
  }

  checkpoint(): void {
    if (this.transactionDepth > 0) return;
    const data = this.db.export();
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, Buffer.from(data));
    fs.renameSync(tmp, this.filePath);
  }

  close(): void {
    this.checkpoint();
    this.db.close();
  }
}

export function openWritableDatabase(filePath: string): WritableDb {
  if (useSqlJs === null) {
    useSqlJs = !canUseBetterSqlite();
  }
  if (useSqlJs) {
    if (!sqlJsModule) {
      throw new Error('sql.js backend not initialized — call initWritableSqliteBackend() first');
    }
    return new SqlJsWritableDb(filePath);
  }
  const BetterSqlite = tryBetterSqlite();
  if (BetterSqlite) {
    try {
      return new BetterSqliteWritableDb(filePath);
    } catch {
      /* fall through to sql.js if native load fails */
    }
  }
  if (!sqlJsModule) {
    throw new Error('No SQLite backend available');
  }
  return new SqlJsWritableDb(filePath);
}
