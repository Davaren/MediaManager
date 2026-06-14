import * as fs from 'fs';
import { userDataFile } from './paths';

export interface HashEntry {
  sha256?: string;
  dhash?: string;
}

interface HashData {
  hashes: Record<string, HashEntry>;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

export class HashStore {
  private file = userDataFile('hashes.json');
  private data: HashData;
  private dirty = false;
  private saveTimer: NodeJS.Timeout | null = null;
  private pending = new Map<string, HashEntry>();

  constructor() {
    this.data = readJson(this.file, { hashes: {} });
  }

  get(id: string): HashEntry | undefined {
    const pending = this.pending.get(id);
    if (pending) return { ...this.data.hashes[id], ...pending };
    return this.data.hashes[id];
  }

  set(id: string, entry: Partial<HashEntry>): void {
    const existing = this.get(id) ?? {};
    const merged = { ...existing, ...entry };
    this.pending.set(id, merged);
    this.scheduleSave();
  }

  setBatch(entries: Map<string, HashEntry>): void {
    for (const [id, entry] of entries) {
      const existing = this.get(id) ?? {};
      this.pending.set(id, { ...existing, ...entry });
    }
    this.scheduleSave();
  }

  remove(id: string): void {
    delete this.data.hashes[id];
    this.pending.delete(id);
    this.dirty = true;
    this.scheduleSave();
  }

  rekey(oldId: string, newId: string): void {
    const entry = this.get(oldId);
    if (!entry) return;
    delete this.data.hashes[oldId];
    this.pending.delete(oldId);
    this.data.hashes[newId] = entry;
    this.pending.set(newId, entry);
    this.dirty = true;
    this.scheduleSave();
  }

  removeByIds(ids: Iterable<string>): void {
    for (const id of ids) {
      delete this.data.hashes[id];
      this.pending.delete(id);
    }
    this.dirty = true;
    this.scheduleSave();
  }

  clearHashesForPhoto(id: string): void {
    delete this.data.hashes[id];
    this.pending.delete(id);
    this.dirty = true;
    this.scheduleSave();
  }

  private scheduleSave(): void {
    this.dirty = true;
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    if (!this.dirty && this.pending.size === 0) return;
    for (const [id, entry] of this.pending) {
      if (entry.sha256 || entry.dhash) {
        this.data.hashes[id] = entry;
      } else {
        delete this.data.hashes[id];
      }
    }
    this.pending.clear();
    writeJsonAtomic(this.file, this.data);
    this.dirty = false;
  }

  /** Pull hashes out of legacy index records during migration. */
  migrateFromRecords(
    photos: Record<string, { sha256?: string; dhash?: string }>,
  ): number {
    let migrated = 0;
    for (const [id, photo] of Object.entries(photos)) {
      if (!photo.sha256 && !photo.dhash) continue;
      const existing = this.data.hashes[id] ?? {};
      this.data.hashes[id] = {
        sha256: photo.sha256 ?? existing.sha256,
        dhash: photo.dhash ?? existing.dhash,
      };
      delete photo.sha256;
      delete photo.dhash;
      migrated++;
    }
    if (migrated > 0) {
      this.dirty = true;
      this.flush();
    }
    return migrated;
  }
}
