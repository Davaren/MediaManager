import * as fs from 'fs';
import { userDataFile } from './paths';
import { createDefaultSecretCrypto, type SecretCrypto } from './secretCrypto';

function readJson(file: string): Record<string, string> {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

export class BackupPasswordStore {
  private file = userDataFile('backup-passwords.json');
  private crypto: SecretCrypto;
  private data: Record<string, string>;

  constructor(crypto?: SecretCrypto) {
    this.crypto = crypto ?? createDefaultSecretCrypto();
    this.data = readJson(this.file);
  }

  has(locationId: string): boolean {
    return locationId in this.data;
  }

  get(locationId: string): string | null {
    const enc = this.data[locationId];
    if (!enc) return null;
    try {
      return this.crypto.decrypt(enc);
    } catch {
      delete this.data[locationId];
      writeJsonAtomic(this.file, this.data);
      return null;
    }
  }

  save(locationId: string, password: string): void {
    this.data[locationId] = this.crypto.encrypt(password);
    writeJsonAtomic(this.file, this.data);
  }

  remove(locationId: string): void {
    if (!(locationId in this.data)) return;
    delete this.data[locationId];
    writeJsonAtomic(this.file, this.data);
  }
}
