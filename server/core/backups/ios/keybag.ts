import * as crypto from 'crypto';

type TlvMap = Map<string, Buffer[]>;

function readTlv(data: Buffer): TlvMap {
  const map: TlvMap = new Map();
  let offset = 0;
  while (offset + 8 <= data.length) {
    const tag = data.subarray(offset, offset + 4).toString('ascii');
    offset += 4;
    const length = data.readUInt32BE(offset);
    offset += 4;
    const value = data.subarray(offset, offset + length);
    offset += length;
    const list = map.get(tag) ?? [];
    list.push(value);
    map.set(tag, list);
  }
  return map;
}

function aesUnwrap(kek: Buffer, wrapped: Buffer): Buffer {
  const n = wrapped.length / 8 - 1;
  if (n < 1) throw new Error('Invalid wrapped key length');
  const a = Buffer.from(wrapped.subarray(0, 8));
  const r: Buffer[] = [];
  for (let i = 0; i < n; i++) {
    r.push(Buffer.from(wrapped.subarray(8 + i * 8, 16 + i * 8)));
  }
  const cipher = crypto.createDecipheriv('aes-256-ecb', kek, null);
  cipher.setAutoPadding(false);
  for (let j = 5; j >= 0; j--) {
    for (let i = n; i >= 1; i--) {
      const t = n * j + i;
      const b = Buffer.alloc(8);
      b.writeUInt32BE(Math.floor(t / 0x100000000), 0);
      b.writeUInt32BE(t >>> 0, 4);
      const buf = Buffer.concat([a, b, r[i - 1]]);
      const out = Buffer.concat([cipher.update(buf), cipher.final()]);
      a.set(out.subarray(0, 8));
      r[i - 1] = out.subarray(8, 16);
    }
  }
  if (a.toString('hex') !== 'a6a6a6a6a6a6a6a6') {
    throw new Error('AES key unwrap failed');
  }
  return Buffer.concat(r);
}

function aesDecryptCbc(data: Buffer, key: Buffer, iv: Buffer = Buffer.alloc(16)): Buffer {
  const decipher = crypto.createDecipheriv(`aes-${key.length * 8}-cbc`, key, iv);
  decipher.setAutoPadding(false);
  const out = Buffer.concat([decipher.update(data), decipher.final()]);
  const pad = out[out.length - 1];
  if (pad > 0 && pad <= 16) return out.subarray(0, out.length - pad);
  return out;
}

export class Keybag {
  private attrs: TlvMap;
  private classKeys = new Map<number, Buffer>();
  private unlocked = false;

  constructor(data: Buffer) {
    this.attrs = readTlv(data);
  }

  get version(): number {
    const vers = this.attrs.get('VERS')?.[0];
    return vers ? vers.readUInt32BE(0) : 0;
  }

  unlockWithPassphrase(passphrase: string): boolean {
    try {
      const dpsl = this.attrs.get('DPSL')?.[0];
      const dpw = this.attrs.get('DPWK')?.[0];
      const salt = this.attrs.get('SALT')?.[0];
      const iterBuf = this.attrs.get('ITER')?.[0];
      if (!salt || !iterBuf) return false;

      const iterations = iterBuf.readUInt32BE(0);
      let kek = crypto.pbkdf2Sync(passphrase, salt, iterations, 32, 'sha1');

      if (dpsl && dpw) {
        const doubleSalt = crypto.pbkdf2Sync(passphrase, dpsl, 32, 32, 'sha256');
        kek = Buffer.from(aesUnwrap(doubleSalt, dpw));
      }

      const classes = this.attrs.get('CLAS') ?? [];
      const wpky = this.attrs.get('WPKY') ?? [];
      for (let i = 0; i < classes.length; i++) {
        const classNum = classes[i].readUInt32BE(0);
        const wrapped = wpky[i];
        if (!wrapped) continue;
        try {
          const unwrapped = aesUnwrap(kek, wrapped);
          this.classKeys.set(classNum, unwrapped);
        } catch {
          // some class keys may not unwrap with passphrase-only backups
        }
      }

      this.unlocked = this.classKeys.size > 0;
      return this.unlocked;
    } catch {
      return false;
    }
  }

  isUnlocked(): boolean {
    return this.unlocked;
  }

  unwrapKeyForClass(protectionClass: number, wrappedKey: Buffer): Buffer {
    const classKey = this.classKeys.get(protectionClass);
    if (!classKey) throw new Error(`No key for protection class ${protectionClass}`);
    return aesUnwrap(classKey, wrappedKey);
  }

  decryptManifest(encryptedDb: Buffer, manifestKeyWrapped: Buffer, protectionClass: number): Buffer {
    const key = this.unwrapKeyForClass(protectionClass, manifestKeyWrapped);
    const trimmed = encryptedDb.subarray(0, encryptedDb.length - (encryptedDb.length % 16));
    return aesDecryptCbc(trimmed, key);
  }

  decryptFile(encrypted: Buffer, wrappedKey: Buffer, protectionClass: number, size?: number): Buffer {
    const key = this.unwrapKeyForClass(protectionClass, wrappedKey);
    const trimmed = encrypted.subarray(0, encrypted.length - (encrypted.length % 16));
    let decrypted = aesDecryptCbc(trimmed, key);
    if (size !== undefined && size > 0 && decrypted.length > size) {
      decrypted = decrypted.subarray(0, size);
    }
    return decrypted;
  }
}

export { aesDecryptCbc };
