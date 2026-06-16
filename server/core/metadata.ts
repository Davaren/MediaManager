import * as fs from 'fs';
import type { PhotoMetadata, PhotoMetadataUpdate, PhotoRecord } from '../../src/shared/types';
import { defaultDateTakenMs, shouldPopulateDateTaken } from '../../src/shared/photoDate';
import { userDataFile } from './paths';

interface MetadataFile {
  entries: Record<string, PhotoMetadata>;
}

function readJson<T>(file: string, fallback: T): T {
  try {
    return { ...fallback, ...JSON.parse(fs.readFileSync(file, 'utf8')) };
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(file: string, data: unknown): void {
  const tmp = `${file}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data));
  fs.renameSync(tmp, file);
}

function normalizeTags(tags: string[] | undefined): string[] | undefined {
  if (!tags) return undefined;
  const cleaned = [...new Set(tags.map((t) => t.trim()).filter(Boolean))];
  return cleaned.length > 0 ? cleaned : undefined;
}

function normalizeMetadata(meta: PhotoMetadata): PhotoMetadata | null {
  const caption = meta.caption?.trim();
  const notes = meta.notes?.trim();
  const tags = normalizeTags(meta.tags);
  const rating =
    meta.rating !== undefined && meta.rating >= 1 && meta.rating <= 5
      ? Math.round(meta.rating)
      : undefined;
  const dateTakenMs =
    meta.dateTakenMs !== undefined && Number.isFinite(meta.dateTakenMs) && meta.dateTakenMs > 0
      ? Math.round(meta.dateTakenMs)
      : undefined;

  const normalized: PhotoMetadata = {};
  if (caption) normalized.caption = caption;
  if (tags) normalized.tags = tags;
  if (rating) normalized.rating = rating;
  if (notes) normalized.notes = notes;
  if (dateTakenMs) normalized.dateTakenMs = dateTakenMs;
  if (meta.updatedAt) normalized.updatedAt = meta.updatedAt;

  return Object.keys(normalized).length > 0 ? normalized : null;
}

export class MetadataStore {
  private file = userDataFile('metadata.json');
  private data: MetadataFile;
  private saveTimer: NodeJS.Timeout | null = null;

  constructor() {
    this.data = readJson(this.file, { entries: {} });
  }

  get(photoId: string): PhotoMetadata | null {
    return this.data.entries[photoId] ?? null;
  }

  getForSummary(photoId: string): PhotoMetadata | undefined {
    const meta = this.get(photoId);
    return meta ?? undefined;
  }

  ensureDefaultDateTaken(
    photoId: string,
    photo: Pick<PhotoRecord, 'mtimeMs' | 'birthtimeMs'>,
  ): void {
    if (!shouldPopulateDateTaken(this.get(photoId))) return;
    this.update(photoId, { dateTakenMs: defaultDateTakenMs(photo) });
  }

  backfillMissingDateTaken(photos: PhotoRecord[]): number {
    let updated = 0;
    for (const photo of photos) {
      if (!shouldPopulateDateTaken(this.get(photo.id))) continue;
      this.update(photo.id, { dateTakenMs: defaultDateTakenMs(photo) });
      updated++;
    }
    if (updated > 0) this.flush();
    return updated;
  }

  update(photoId: string, patch: PhotoMetadataUpdate): PhotoMetadata {
    const existing = this.data.entries[photoId] ?? {};
    const merged: PhotoMetadata = { ...existing, updatedAt: Date.now() };

    if (patch.caption !== undefined) merged.caption = patch.caption;
    if (patch.notes !== undefined) merged.notes = patch.notes;
    if (patch.tags !== undefined) {
      merged.tags = normalizeTags(patch.tags) ?? [];
    }
    if (patch.rating !== undefined) {
      if (patch.rating === null || patch.rating === 0) delete merged.rating;
      else merged.rating = patch.rating;
    }
    if (patch.dateTakenMs !== undefined) {
      if (patch.dateTakenMs === null) delete merged.dateTakenMs;
      else merged.dateTakenMs = patch.dateTakenMs;
    }

    const normalized = normalizeMetadata(merged);
    if (!normalized) {
      delete this.data.entries[photoId];
      this.scheduleSave();
      return {};
    }

    this.data.entries[photoId] = normalized;
    this.scheduleSave();
    return normalized;
  }

  delete(photoId: string): void {
    if (!this.data.entries[photoId]) return;
    delete this.data.entries[photoId];
    this.scheduleSave();
  }

  rekey(oldId: string, newId: string): void {
    const entry = this.data.entries[oldId];
    if (!entry) return;
    delete this.data.entries[oldId];
    this.data.entries[newId] = entry;
    this.scheduleSave();
  }

  /** Debounced save so bulk scans don't rewrite the file per photo. */
  private scheduleSave(): void {
    if (this.saveTimer) clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => this.flush(), 500);
  }

  flush(): void {
    if (this.saveTimer) {
      clearTimeout(this.saveTimer);
      this.saveTimer = null;
    }
    writeJsonAtomic(this.file, this.data);
  }
}

let sharedStore: MetadataStore | null = null;

export function getMetadataStore(): MetadataStore {
  if (!sharedStore) sharedStore = new MetadataStore();
  return sharedStore;
}

export function rekeyMetadata(oldId: string, newId: string): void {
  getMetadataStore().rekey(oldId, newId);
}
