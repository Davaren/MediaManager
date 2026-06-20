import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { initReadonlySqliteBackend, openReadonlyDatabase } from '../../../sqlite/readonlyDb';
import { detectAndroidSmsSchema } from '../../handlers/phone/android/index';
import { detectIosContactsSchema, detectIosSmsSchema } from '../../handlers/phone/ios/index';
import { detectPhoneSchema } from './index';
import { findAndroidPhoneDb } from '../../android/findPhoneDb';
import { sortIosDbCandidates } from '../dbPaths/sortCandidates';
import { IOS_DB_CANDIDATES } from '../dbPaths/ios';

async function withTempDb(
  name: string,
  setupSql: string[],
  fn: (dbPath: string) => void | Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-phone-'));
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

describe('phone schema detection', () => {
  before(async () => {
    await initReadonlySqliteBackend();
  });

  it('detects ios.sms.modern from chat tables', async () => {
    await withTempDb(
      'sms.db',
      [
        `CREATE TABLE chat (ROWID INTEGER PRIMARY KEY, display_name TEXT);`,
        `CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);`,
        `CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, date INTEGER, is_from_me INTEGER);`,
      ],
      (dbPath) => {
        openReadonlyDatabase(dbPath).close();
        assert.equal(detectIosSmsSchema(dbPath), 'modern');
        assert.equal(detectPhoneSchema('ios', dbPath, 'sms'), 'ios.sms.modern');
      },
    );
  });

  it('detects ios.sms.legacy from msg_group tables', async () => {
    await withTempDb(
      'sms.db',
      [
        `CREATE TABLE msg_group (ROWID INTEGER PRIMARY KEY);`,
        `CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, date INTEGER, group_id INTEGER);`,
      ],
      (dbPath) => {
        assert.equal(detectIosSmsSchema(dbPath), 'legacy');
        assert.equal(detectPhoneSchema('ios', dbPath, 'sms'), 'ios.sms.legacy');
      },
    );
  });

  it('detects ios.contacts.zabcd from ZABCDRECORD', async () => {
    await withTempDb(
      'AddressBook-v22.abcddb',
      [
        `CREATE TABLE ZABCDRECORD (Z_PK INTEGER PRIMARY KEY, ZFIRSTNAME TEXT, ZLASTNAME TEXT, ZORGANIZATION TEXT, ZCONTACTINDEX INTEGER);`,
        `CREATE TABLE ZABCDPHONENUMBER (ZOWNER INTEGER, ZFULLNUMBER TEXT);`,
      ],
      (dbPath) => {
        assert.equal(detectIosContactsSchema(dbPath), 'zabcd');
        assert.equal(detectPhoneSchema('ios', dbPath, 'contacts'), 'ios.contacts.zabcd');
      },
    );
  });

  it('detects ios.contacts.abperson from ABPerson', async () => {
    await withTempDb(
      'AddressBook.sqlitedb',
      [
        `CREATE TABLE ABPerson (ROWID INTEGER PRIMARY KEY, First TEXT, Last TEXT, Organization TEXT);`,
        `CREATE TABLE ABMultiValue (record_id INTEGER, property INTEGER, value TEXT);`,
      ],
      (dbPath) => {
        assert.equal(detectIosContactsSchema(dbPath), 'abperson');
        assert.equal(detectPhoneSchema('ios', dbPath, 'contacts'), 'ios.contacts.abperson');
      },
    );
  });

  it('detects android.sms.bugle from conversation tables', async () => {
    await withTempDb(
      'bugle_db',
      [
        `CREATE TABLE conversation (_id INTEGER PRIMARY KEY, name TEXT, sort_timestamp INTEGER);`,
        `CREATE TABLE messages (_id INTEGER PRIMARY KEY, conversation_id INTEGER);`,
        `CREATE TABLE parts (_id INTEGER PRIMARY KEY, message_id INTEGER, text TEXT);`,
      ],
      (dbPath) => {
        assert.equal(detectAndroidSmsSchema(dbPath), 'bugle');
        assert.equal(detectPhoneSchema('android', dbPath, 'sms'), 'android.sms.bugle');
      },
    );
  });

  it('detects android.sms.mms from threads table', async () => {
    await withTempDb(
      'mmssms.db',
      [
        `CREATE TABLE threads (_id INTEGER PRIMARY KEY, name TEXT);`,
        `CREATE TABLE pdu (_id INTEGER PRIMARY KEY, thread_id INTEGER, body TEXT, date INTEGER, msg_box INTEGER);`,
      ],
      (dbPath) => {
        assert.equal(detectAndroidSmsSchema(dbPath), 'mms');
        assert.equal(detectPhoneSchema('android', dbPath, 'sms'), 'android.sms.mms');
      },
    );
  });

  it('detects android.sms.telephony from sms table', async () => {
    await withTempDb(
      'telephony.db',
      [
        `CREATE TABLE sms (_id INTEGER PRIMARY KEY, thread_id INTEGER, address TEXT, body TEXT, date INTEGER, type INTEGER);`,
      ],
      (dbPath) => {
        assert.equal(detectAndroidSmsSchema(dbPath), 'telephony');
        assert.equal(detectPhoneSchema('android', dbPath, 'sms'), 'android.sms.telephony');
      },
    );
  });
});

describe('sortIosDbCandidates', () => {
  it('prefers abcddb on iOS 17', () => {
    const sorted = sortIosDbCandidates(IOS_DB_CANDIDATES.contacts, '17.5.1');
    assert.match(sorted[0].relativePath, /abcddb/);
  });

  it('prefers legacy sqlitedb on iOS 9', () => {
    const sorted = sortIosDbCandidates(IOS_DB_CANDIDATES.contacts, '9.3');
    assert.match(sorted[0].relativePath, /AddressBook\.sqlitedb/);
  });
});

describe('findAndroidPhoneDb ranking', () => {
  it('prefers bugle_db over mmssms.db', async () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-android-'));
    const phoneDb = path.join(dir, 'phone-db');
    fs.mkdirSync(phoneDb, { recursive: true });

    const SQL = await initSqlJs({
      locateFile: (file) => require.resolve(`sql.js/dist/${file}`),
    });

    const mms = new SQL.Database();
    mms.run(`CREATE TABLE threads (_id INTEGER PRIMARY KEY);`);
    mms.run(`CREATE TABLE pdu (_id INTEGER PRIMARY KEY, thread_id INTEGER, body TEXT, date INTEGER, msg_box INTEGER);`);
    fs.writeFileSync(path.join(phoneDb, 'mmssms.db'), Buffer.from(mms.export()));
    mms.close();

    const bugle = new SQL.Database();
    bugle.run(`CREATE TABLE conversation (_id INTEGER PRIMARY KEY, name TEXT);`);
    bugle.run(`CREATE TABLE messages (_id INTEGER PRIMARY KEY, conversation_id INTEGER);`);
    bugle.run(`CREATE TABLE parts (_id INTEGER PRIMARY KEY, message_id INTEGER, text TEXT);`);
    fs.writeFileSync(path.join(phoneDb, 'bugle_db'), Buffer.from(bugle.export()));
    bugle.close();

    try {
      const picked = findAndroidPhoneDb(dir, 'sms');
      assert.ok(picked?.includes('bugle_db'));
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
});
