import * as crypto from 'crypto';
import * as fs from 'fs';
import { userDataFile } from './paths';

const KEY_FILE = userDataFile('.backup-secrets-key');
const ALGO = 'aes-256-gcm';

export interface SecretCrypto {
  encrypt(plain: string): string;
  decrypt(cipher: string): string;
}

function loadOrCreateKey(): Buffer {
  try {
    return fs.readFileSync(KEY_FILE);
  } catch {
    const key = crypto.randomBytes(32);
    fs.writeFileSync(KEY_FILE, key, { mode: 0o600 });
    return key;
  }
}

export function createDefaultSecretCrypto(): SecretCrypto {
  const key = loadOrCreateKey();
  return {
    encrypt(plain: string): string {
      const iv = crypto.randomBytes(12);
      const cipher = crypto.createCipheriv(ALGO, key, iv);
      const enc = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
      const tag = cipher.getAuthTag();
      return Buffer.concat([iv, tag, enc]).toString('base64');
    },
    decrypt(cipher: string): string {
      const buf = Buffer.from(cipher, 'base64');
      const iv = buf.subarray(0, 12);
      const tag = buf.subarray(12, 28);
      const data = buf.subarray(28);
      const decipher = crypto.createDecipheriv(ALGO, key, iv);
      decipher.setAuthTag(tag);
      return Buffer.concat([decipher.update(data), decipher.final()]).toString('utf8');
    },
  };
}
