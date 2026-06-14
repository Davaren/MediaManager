import * as crypto from 'crypto';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { parseAbHeader } from './abHeader';

const HEADER_SIZE = 24;

/** PBKDF2 + AES-256-CTR decryption for encrypted Android backups (ABE-compatible). */
function decryptAbPayload(encrypted: Buffer, password: string): Buffer {
  if (encrypted.length < 16) throw new Error('Encrypted backup payload too small');
  const salt = encrypted.subarray(0, 14);
  const check = encrypted.subarray(14, 16);
  const cipherData = encrypted.subarray(16);

  const key = crypto.pbkdf2Sync(password, salt, 1000, 32, 'sha1');
  const iv = Buffer.alloc(16, 0);
  const decipher = crypto.createDecipheriv('aes-256-ctr', key, iv);
  const decrypted = Buffer.concat([decipher.update(cipherData), decipher.final()]);

  const expected = crypto.createHash('sha1').update(decrypted.subarray(0, Math.min(512, decrypted.length))).digest();
  if (!expected.subarray(0, 2).equals(check)) {
    throw new Error('Incorrect Android backup password.');
  }
  return decrypted;
}

export function extractAbTarBuffer(abPath: string, password?: string): Buffer {
  const raw = fs.readFileSync(abPath);
  const header = parseAbHeader(raw.subarray(0, HEADER_SIZE));
  let payload = raw.subarray(HEADER_SIZE);

  if (header.encryption === 'AES-256') {
    if (!password) throw new Error('This Android backup is encrypted. Enter the backup password.');
    payload = Buffer.from(decryptAbPayload(payload, password));
  }

  if (header.compressed) {
    try {
      payload = Buffer.from(zlib.inflateRawSync(payload));
    } catch {
      payload = Buffer.from(zlib.inflateSync(payload));
    }
  }

  return payload;
}
