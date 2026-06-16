import type { PhotoMetadata, PhotoRecord, PhotoSummary, Settings } from '../../shared/types';
import { DEFAULT_AI_SETTINGS } from '../../shared/types';
import { defaultDateTakenMs, shouldPopulateDateTaken } from '../../shared/photoDate';
import { getMobileEditUpdatedAt } from './edits';

export interface MobilePhotoRecord extends PhotoRecord {
  /** Resolvable URI for the device gallery asset. */
  assetUri: string;
  /** Native media identifier from the gallery plugin. */
  assetId: string;
}

export interface MobileIndexData {
  photos: Record<string, MobilePhotoRecord>;
  revision: number;
}

export interface MobileHashEntry {
  sha256?: string;
  dhash?: string;
}

export interface MobileStoreData {
  settings: Settings;
  index: MobileIndexData;
  hashes: Record<string, MobileHashEntry>;
  metadata: Record<string, PhotoMetadata>;
  editFlags: Record<string, boolean>;
}

const DEFAULT_SETTINGS: Settings = { theme: 'system', locations: [], ai: DEFAULT_AI_SETTINGS };

let cache: MobileStoreData | null = null;

async function readJson<T>(key: string, fallback: T): Promise<T> {
  const { Preferences } = await import('@capacitor/preferences');
  const { value } = await Preferences.get({ key });
  if (!value) return fallback;
  try {
    return { ...fallback, ...JSON.parse(value) } as T;
  } catch {
    return fallback;
  }
}

async function writeJson(key: string, data: unknown): Promise<void> {
  const { Preferences } = await import('@capacitor/preferences');
  await Preferences.set({ key, value: JSON.stringify(data) });
}

export async function loadMobileStore(): Promise<MobileStoreData> {
  if (cache) return cache;
  const [settings, index, hashes, metadata, editFlags] = await Promise.all([
    readJson<Settings>('mm-settings', DEFAULT_SETTINGS),
    readJson<MobileIndexData>('mm-index', { photos: {}, revision: 0 }),
    readJson<Record<string, MobileHashEntry>>('mm-hashes', {}),
    readJson<Record<string, PhotoMetadata>>('mm-metadata', {}),
    readJson<Record<string, boolean>>('mm-edit-flags', {}),
  ]);
  cache = {
    settings: { ...DEFAULT_SETTINGS, ...settings, ai: { ...DEFAULT_AI_SETTINGS, ...settings.ai } },
    index: { photos: index.photos ?? {}, revision: index.revision ?? 0 },
    hashes,
    metadata,
    editFlags,
  };
  return cache;
}

export function getMobileStoreSync(): MobileStoreData {
  if (!cache) throw new Error('Mobile store not loaded');
  return cache;
}

export async function saveSettings(settings: Settings): Promise<void> {
  const store = await loadMobileStore();
  store.settings = settings;
  await writeJson('mm-settings', store.settings);
}

export async function saveIndex(index: MobileIndexData): Promise<void> {
  const store = await loadMobileStore();
  store.index = index;
  await writeJson('mm-index', store.index);
}

export async function saveHashes(hashes: Record<string, MobileHashEntry>): Promise<void> {
  const store = await loadMobileStore();
  store.hashes = hashes;
  await writeJson('mm-hashes', store.hashes);
}

export async function saveMetadataMap(metadata: Record<string, PhotoMetadata>): Promise<void> {
  const store = await loadMobileStore();
  store.metadata = metadata;
  await writeJson('mm-metadata', store.metadata);
}

export async function saveEditFlags(editFlags: Record<string, boolean>): Promise<void> {
  const store = await loadMobileStore();
  store.editFlags = editFlags;
  await writeJson('mm-edit-flags', store.editFlags);
}

export function toPhotoSummary(
  photo: MobilePhotoRecord,
  options: { hasEdits?: boolean; editUpdatedAt?: number; metadata?: PhotoMetadata } = {},
): PhotoSummary {
  const summary: PhotoSummary = {
    id: photo.id,
    name: photo.name,
    ext: photo.ext,
    kind: photo.kind,
    size: photo.size,
    mtimeMs: photo.mtimeMs,
    birthtimeMs: photo.birthtimeMs,
    locationId: photo.locationId,
    width: photo.width,
    height: photo.height,
    durationMs: photo.durationMs,
  };
  if (options.hasEdits) summary.hasEdits = true;
  if (options.editUpdatedAt !== undefined) summary.editUpdatedAt = options.editUpdatedAt;
  if (options.metadata) summary.metadata = options.metadata;
  return summary;
}

export function backfillMobileDateTaken(store: MobileStoreData): boolean {
  let changed = false;
  for (const photo of Object.values(store.index.photos)) {
    if (!shouldPopulateDateTaken(store.metadata[photo.id])) continue;
    store.metadata[photo.id] = {
      ...(store.metadata[photo.id] ?? {}),
      dateTakenMs: defaultDateTakenMs(photo),
      updatedAt: Date.now(),
    };
    changed = true;
  }
  return changed;
}

export function allSummaries(store: MobileStoreData): PhotoSummary[] {
  return Object.values(store.index.photos).map((photo) => {
    const hasEdits = !!store.editFlags[photo.id];
    return toPhotoSummary(photo, {
      hasEdits,
      editUpdatedAt: hasEdits ? getMobileEditUpdatedAt(photo.id) : undefined,
      metadata: store.metadata[photo.id],
    });
  });
}
