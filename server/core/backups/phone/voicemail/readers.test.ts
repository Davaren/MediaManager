import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { initReadonlySqliteBackend } from '../../../sqlite/readonlyDb';
import { readIosVoicemail, readAndroidVoicemail } from './readers';

async function withTempDb(
  name: string,
  setupSql: string[],
  fn: (dbPath: string) => void | Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-vm-'));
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

describe('voicemail readers', () => {
  before(async () => {
    await initReadonlySqliteBackend();
  });

  it('sets audioAvailable when iOS checker finds blob', async () => {
    await withTempDb(
      'voicemail.db',
      [
        `CREATE TABLE ZVOICEMAILMESSAGE (
          Z_PK INTEGER PRIMARY KEY,
          ZDATE REAL,
          ZSENDER TEXT,
          ZDURATION INTEGER,
          ZPATH TEXT,
          ZTEXT TEXT
        );`,
        `INSERT INTO ZVOICEMAILMESSAGE (Z_PK, ZDATE, ZSENDER, ZDURATION, ZPATH, ZTEXT)
         VALUES (1, 700000000, '+15551234567', 42, '00000001.amr', 'Hello there');`,
      ],
      (dbPath) => {
        const checkAudio = (rel: string) => rel.includes('00000001.amr');
        const entries = readIosVoicemail(dbPath, undefined, { checkAudio });
        assert.equal(entries.length, 1);
        assert.equal(entries[0].audioAvailable, true);
        assert.equal(entries[0].transcript, 'Hello there');
        assert.equal(entries[0].durationSec, 42);
      },
    );
  });

  it('returns Android voicemail metadata without audio', async () => {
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
         VALUES (1, '+15557778888', 1700000000000, 22, 4, 'Carol');`,
      ],
      (dbPath) => {
        const entries = readAndroidVoicemail(dbPath);
        assert.equal(entries.length, 1);
        assert.equal(entries[0].contactName, 'Carol');
        assert.equal(entries[0].audioAvailable, false);
        assert.equal(entries[0].durationSec, 22);
      },
    );
  });
});
