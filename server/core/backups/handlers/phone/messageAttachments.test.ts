import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { describe, it, before } from 'node:test';
import assert from 'node:assert/strict';
import initSqlJs from 'sql.js';
import { initReadonlySqliteBackend } from '../../../sqlite/readonlyDb';
import { readIosMessages } from './ios/index';
import { readAndroidMessages } from './android/index';

async function withTempDb(
  name: string,
  setupSql: string[],
  fn: (dbPath: string) => void | Promise<void>,
): Promise<void> {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'mm-phone-msg-'));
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

describe('phone message attachment batching', () => {
  before(async () => {
    await initReadonlySqliteBackend();
  });

  it('resolves modern iOS message attachments + handles via the batched query', async () => {
    await withTempDb(
      'sms.db',
      [
        `CREATE TABLE message (ROWID INTEGER PRIMARY KEY, text TEXT, date INTEGER, is_from_me INTEGER, handle_id INTEGER, cache_has_attachments INTEGER);`,
        `CREATE TABLE chat_message_join (chat_id INTEGER, message_id INTEGER);`,
        `CREATE TABLE handle (ROWID INTEGER PRIMARY KEY, id TEXT);`,
        `CREATE TABLE attachment (ROWID INTEGER PRIMARY KEY, transfer_name TEXT, mime_type TEXT, filename TEXT);`,
        `CREATE TABLE message_attachment_join (message_id INTEGER, attachment_id INTEGER);`,
        `INSERT INTO message VALUES (1, 'hi', 100, 1, 10, 0), (2, 'pic', 200, 0, 11, 1);`,
        `INSERT INTO chat_message_join VALUES (5, 1), (5, 2);`,
        `INSERT INTO handle VALUES (10, '+15551234567'), (11, '+15559999999');`,
        `INSERT INTO attachment VALUES (100, 'photo.jpg', 'image/jpeg', '/path/photo.jpg');`,
        `INSERT INTO message_attachment_join VALUES (2, 100);`,
      ],
      (dbPath) => {
        const { messages } = readIosMessages(dbPath, { chatId: 5 });
        assert.equal(messages.length, 2);
        // oldest first after the reader's reverse()
        assert.equal(messages[0]!.id, 1);
        assert.equal(messages[0]!.handle, '+15551234567');
        assert.equal(messages[0]!.attachments, undefined);

        assert.equal(messages[1]!.id, 2);
        assert.equal(messages[1]!.handle, '+15559999999');
        assert.equal(messages[1]!.attachments?.length, 1);
        assert.equal(messages[1]!.attachments?.[0]?.fileName, 'photo.jpg');
        assert.equal(messages[1]!.attachments?.[0]?.mimeType, 'image/jpeg');
        assert.equal(messages[1]!.attachments?.[0]?.storagePath, '/path/photo.jpg');
      },
    );
  });

  it('resolves Android MMS handles + attachments via the batched query', async () => {
    await withTempDb(
      'mmssms.db',
      [
        `CREATE TABLE pdu (_id INTEGER PRIMARY KEY, thread_id INTEGER, body TEXT, date INTEGER, msg_box INTEGER);`,
        `CREATE TABLE addr (_id INTEGER PRIMARY KEY, msg_id INTEGER, address TEXT, type INTEGER);`,
        `CREATE TABLE part (_id INTEGER PRIMARY KEY, mid INTEGER, ct TEXT, _data TEXT);`,
        `INSERT INTO pdu VALUES (1, 7, 'hello', 1000, 1), (2, 7, 'mms', 2000, 1);`,
        `INSERT INTO addr VALUES (1, 1, '+15551112222', 137), (2, 2, '+15553334444', 151);`,
        `INSERT INTO part VALUES (10, 2, 'image/jpeg', '/data/img.jpg');`,
      ],
      (dbPath) => {
        const { messages } = readAndroidMessages(dbPath, { chatId: 7 });
        assert.equal(messages.length, 2);
        assert.equal(messages[0]!.id, 1);
        assert.equal(messages[0]!.handle, '+15551112222');
        assert.equal(messages[0]!.attachments, undefined);

        assert.equal(messages[1]!.id, 2);
        assert.equal(messages[1]!.handle, '+15553334444');
        assert.equal(messages[1]!.attachments?.length, 1);
        assert.equal(messages[1]!.attachments?.[0]?.fileName, '/data/img.jpg');
        assert.equal(messages[1]!.attachments?.[0]?.mimeType, 'image/jpeg');
      },
    );
  });
});
