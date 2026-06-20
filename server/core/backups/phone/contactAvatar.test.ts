import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { initReadonlySqliteBackend, openReadonlyDatabase } from '../../sqlite/readonlyDb';
import {
  detectImageMime,
  iosContactHasAvatar,
  readIosContactAvatar,
  readIosContactAvatarFromDb,
} from './contactAvatar';

async function withTempDb(
  name: string,
  setupSql: string[],
  fn: (dbPath: string, db: ReturnType<typeof openReadonlyDatabase>) => void | Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-contact-avatar-'));
  const dbPath = path.join(dir, name);
  const SQL = await initSqlJs({
    locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
  });
  const db = new SQL.Database();
  for (const sql of setupSql) db.run(sql);
  fs.writeFileSync(dbPath, Buffer.from(db.export()));
  db.close();
  try {
    await fn(dbPath, openReadonlyDatabase(dbPath));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

const jpegHeader = Buffer.from([0xff, 0xd8, 0xff, 0x00, 0x01]);

describe('contactAvatar', () => {
  before(async () => {
    await initReadonlySqliteBackend();
  });

  it('detectImageMime recognizes JPEG', () => {
    assert.equal(detectImageMime(jpegHeader), 'image/jpeg');
  });

  it('reads ZABCD thumbnail blob and reports hasAvatar', async () => {
    await withTempDb(
      'AddressBook-v22.abcddb',
      [
        `CREATE TABLE ZABCDRECORD (
          Z_PK INTEGER PRIMARY KEY,
          ZFIRSTNAME TEXT,
          ZLASTNAME TEXT,
          ZORGANIZATION TEXT,
          ZCONTACTINDEX INTEGER,
          ZTHUMBNAILIMAGEDATA BLOB
        );`,
        `INSERT INTO ZABCDRECORD (Z_PK, ZFIRSTNAME, ZLASTNAME, ZCONTACTINDEX, ZTHUMBNAILIMAGEDATA)
         VALUES (1, 'Jane', 'Doe', 1, X'ffd8ff0001');`,
      ],
      async (dbPath, db) => {
        assert.equal(iosContactHasAvatar(db, 1), true);
        db.close();
        const blob = readIosContactAvatar(dbPath, '1');
        assert.ok(blob);
        assert.equal(blob?.subarray(0, 3).toString('hex'), 'ffd8ff');
      },
    );
  });

  it('reads ABPerson legacy thumbnail blob', async () => {
    await withTempDb(
      'AddressBook.sqlitedb',
      [
        `CREATE TABLE ABPerson (
          ROWID INTEGER PRIMARY KEY,
          First TEXT,
          Last TEXT,
          Organization TEXT,
          ABThumbnailImageData BLOB
        );`,
        `INSERT INTO ABPerson (ROWID, First, Last, ABThumbnailImageData)
         VALUES (2, 'John', 'Smith', X'ffd8ff0001');`,
      ],
      async (dbPath, db) => {
        assert.equal(iosContactHasAvatar(db, 2), true);
        db.close();
        const blob = readIosContactAvatar(dbPath, '2');
        assert.ok(blob);
      },
    );
  });

  it('returns null when contact has no avatar data', async () => {
    await withTempDb(
      'AddressBook-v22.abcddb',
      [
        `CREATE TABLE ZABCDRECORD (
          Z_PK INTEGER PRIMARY KEY,
          ZFIRSTNAME TEXT,
          ZLASTNAME TEXT,
          ZCONTACTINDEX INTEGER
        );`,
        `INSERT INTO ZABCDRECORD (Z_PK, ZFIRSTNAME, ZLASTNAME, ZCONTACTINDEX)
         VALUES (3, 'No', 'Photo', 1);`,
      ],
      async (dbPath, db) => {
        assert.equal(iosContactHasAvatar(db, 3), false);
        db.close();
        assert.equal(readIosContactAvatar(dbPath, '3'), null);
      },
    );
  });

  it('reads ZABCDIMAGE table when record has no inline blob', async () => {
    await withTempDb(
      'AddressBook-v22.abcddb',
      [
        `CREATE TABLE ZABCDRECORD (
          Z_PK INTEGER PRIMARY KEY,
          ZFIRSTNAME TEXT,
          ZLASTNAME TEXT,
          ZCONTACTINDEX INTEGER
        );`,
        `CREATE TABLE ZABCDIMAGE (
          Z_PK INTEGER PRIMARY KEY,
          ZOWNER INTEGER,
          ZTHUMBNAILIMAGEDATA BLOB
        );`,
        `INSERT INTO ZABCDRECORD (Z_PK, ZFIRSTNAME, ZLASTNAME, ZCONTACTINDEX)
         VALUES (4, 'Image', 'Table', 1);`,
        `INSERT INTO ZABCDIMAGE (Z_PK, ZOWNER, ZTHUMBNAILIMAGEDATA)
         VALUES (1, 4, X'ffd8ff0001');`,
      ],
      async (dbPath, db) => {
        assert.equal(readIosContactAvatarFromDb(db, '4', true)?.subarray(0, 3).toString('hex'), 'ffd8ff');
      },
    );
  });
});
