import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { initReadonlySqliteBackend } from '../../../sqlite/readonlyDb';
import { readIosCallHistory, readAndroidCallHistory } from './readers';

async function withTempDb(
  name: string,
  setupSql: string[],
  fn: (dbPath: string) => void | Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-calls-'));
  const dbPath = path.join(dir, name);
  const SQL = await initSqlJs({
    locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
  });
  const db = new SQL.Database();
  for (const sql of setupSql) db.run(sql);
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
  db.close();
  try {
    await fn(dbPath);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

describe('call history readers', () => {
  before(async () => {
    await initReadonlySqliteBackend();
  });

  it('maps iOS ZCALLRECORD rows to call entries', async () => {
    await withTempDb(
      'CallHistory.storedata',
      [
        `CREATE TABLE ZCALLRECORD (
          Z_PK INTEGER PRIMARY KEY,
          ZDATE REAL,
          ZDURATION INTEGER,
          ZANSWERED INTEGER,
          ZORIGINATED INTEGER,
          ZADDRESS TEXT,
          ZNAME TEXT
        );`,
        `INSERT INTO ZCALLRECORD (Z_PK, ZDATE, ZDURATION, ZANSWERED, ZORIGINATED, ZADDRESS, ZNAME)
         VALUES (1, 700000000, 125, 1, 0, '+15551234567', 'Alice');`,
        `INSERT INTO ZCALLRECORD (Z_PK, ZDATE, ZDURATION, ZANSWERED, ZORIGINATED, ZADDRESS, ZNAME)
         VALUES (2, 700000100, 0, 0, 0, '+15559876543', NULL);`,
        `INSERT INTO ZCALLRECORD (Z_PK, ZDATE, ZDURATION, ZANSWERED, ZORIGINATED, ZADDRESS, ZNAME)
         VALUES (3, 700000200, 45, 1, 1, '+15551112222', NULL);`,
      ],
      (dbPath) => {
        const calls = readIosCallHistory(dbPath);
        assert.equal(calls.length, 3);
        assert.equal(calls[0].direction, 'outgoing');
        assert.equal(calls[1].direction, 'missed');
        assert.equal(calls[2].direction, 'incoming');
        assert.equal(calls[2].contactName, 'Alice');
        assert.equal(calls[0].durationSec, 45);
        assert.ok(calls[0].dateMs > 0);
      },
    );
  });

  it('maps legacy iOS call table rows to call entries', async () => {
    await withTempDb(
      'call_history.db',
      [
        `CREATE TABLE call (
          ROWID INTEGER PRIMARY KEY,
          address TEXT,
          date REAL,
          duration INTEGER,
          flags INTEGER
        );`,
        `INSERT INTO call (ROWID, address, date, duration, flags)
         VALUES (1, '+15551234567', 1200000000, 60, 4);`,
        `INSERT INTO call (ROWID, address, date, duration, flags)
         VALUES (2, '+15559876543', 1200000100, 0, 5);`,
        `INSERT INTO call (ROWID, address, date, duration, flags)
         VALUES (3, '+15551112222', 1200000200, 30, 1);`,
      ],
      (dbPath) => {
        const calls = readIosCallHistory(dbPath);
        assert.equal(calls.length, 3);
        assert.equal(calls.find((c) => c.number === '+15551234567')?.direction, 'outgoing');
        assert.equal(calls.find((c) => c.number === '+15559876543')?.direction, 'missed');
        assert.equal(calls.find((c) => c.number === '+15551112222')?.direction, 'incoming');
      },
    );
  });

  it('maps Android calls table types to directions', async () => {
    await withTempDb(
      'calllog.db',
      [
        `CREATE TABLE calls (
          _id INTEGER PRIMARY KEY,
          number TEXT,
          date INTEGER,
          duration INTEGER,
          type INTEGER,
          cached_name TEXT
        );`,
        `INSERT INTO calls (_id, number, date, duration, type, cached_name)
         VALUES (1, '+15550001111', 1700000000000, 60, 1, 'Bob');`,
        `INSERT INTO calls (_id, number, date, duration, type, cached_name)
         VALUES (2, '+15550002222', 1700000100000, 30, 2, NULL);`,
        `INSERT INTO calls (_id, number, date, duration, type, cached_name)
         VALUES (3, '+15550003333', 1700000200000, 0, 3, NULL);`,
        `INSERT INTO calls (_id, number, date, duration, type, cached_name)
         VALUES (4, '+15550004444', 1700000300000, 15, 4, NULL);`,
      ],
      (dbPath) => {
        const calls = readAndroidCallHistory(dbPath);
        assert.equal(calls.length, 3);
        assert.equal(calls.find((c) => c.number === '+15550001111')?.direction, 'incoming');
        assert.equal(calls.find((c) => c.number === '+15550002222')?.direction, 'outgoing');
        assert.equal(calls.find((c) => c.number === '+15550003333')?.direction, 'missed');
        assert.equal(calls.some((c) => c.number === '+15550004444'), false);
      },
    );
  });
});
