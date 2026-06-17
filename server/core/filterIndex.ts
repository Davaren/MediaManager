import type { PhotoRecord } from '../../src/shared/types';
import { photoDateInRange } from '../../src/shared/dateRangeQuery';
import { resolveDateTakenMs } from '../../src/shared/photoDate';
import { getAnalysisStore } from './ai/analysisStore';
import { getFacesStore } from './ai/facesStore';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export type PersonMatchMode = 'any' | 'all';

function addToMapSet(map: Map<string, Set<string>>, key: string, photoId: string): void {
  let set = map.get(key);
  if (!set) {
    set = new Set();
    map.set(key, set);
  }
  set.add(photoId);
}

function removeFromMapSet(map: Map<string, Set<string>>, key: string, photoId: string): void {
  const set = map.get(key);
  if (!set) return;
  set.delete(photoId);
  if (set.size === 0) map.delete(key);
}

export function intersectSets(sets: Set<string>[]): Set<string> {
  if (sets.length === 0) return new Set();
  const sorted = [...sets].sort((a, b) => a.size - b.size);
  let result = new Set(sorted[0]);
  for (let i = 1; i < sorted.length; i++) {
    const next = sorted[i]!;
    const narrowed = new Set<string>();
    for (const id of result) {
      if (next.has(id)) narrowed.add(id);
    }
    result = narrowed;
    if (result.size === 0) break;
  }
  return result;
}

export function unionSets(sets: Set<string>[]): Set<string> {
  const result = new Set<string>();
  for (const s of sets) {
    for (const id of s) result.add(id);
  }
  return result;
}

function collectTagsForPhoto(
  photoId: string,
  metadataStore: MetadataStore,
): string[] {
  const metadata = metadataStore.getForSummary(photoId);
  const metaTags = metadata?.tags?.map((t) => t.toLowerCase()) ?? [];
  const analysis = getAnalysisStore().get(photoId);
  const suggested = analysis?.suggestedTags.map((t) => t.toLowerCase()) ?? [];
  const scene = analysis?.sceneTags.map((t) => t.tag.toLowerCase()) ?? [];
  return [...new Set([...metaTags, ...suggested, ...scene])];
}

export class FilterIndex {
  private photosByPerson = new Map<string, Set<string>>();
  private photosByTag = new Map<string, Set<string>>();
  private photosWithFaces = new Set<string>();
  private dateTakenMsByPhoto = new Map<string, number>();
  private dateEntries: { ms: number; photoId: string }[] = [];
  revision = 0;

  clear(): void {
    this.photosByPerson.clear();
    this.photosByTag.clear();
    this.photosWithFaces.clear();
    this.dateTakenMsByPhoto.clear();
    this.dateEntries = [];
    this.revision++;
  }

  getPhotosByPerson(personId: string): Set<string> {
    return new Set(this.photosByPerson.get(personId) ?? []);
  }

  getPhotosForPersonFilter(personIds: string[], personMatch: PersonMatchMode): Set<string> {
    if (personIds.length === 0) return new Set();
    const sets = personIds.map((id) => this.getPhotosByPerson(id));
    return personMatch === 'all' ? intersectSets(sets) : unionSets(sets);
  }

  getPhotosForTags(tags: string[]): Set<string> {
    if (tags.length === 0) return new Set();
    const sets = tags.map((t) => new Set(this.photosByTag.get(t.toLowerCase()) ?? []));
    return intersectSets(sets);
  }

  getPhotosWithFaces(): Set<string> {
    return new Set(this.photosWithFaces);
  }

  getDateTakenMs(photoId: string): number | undefined {
    return this.dateTakenMsByPhoto.get(photoId);
  }

  getPhotosInDateRange(dateFromMs?: number, dateToMs?: number): Set<string> {
    if (dateFromMs === undefined && dateToMs === undefined) return new Set();
    const result = new Set<string>();
    for (const entry of this.dateEntries) {
      if (photoDateInRange(entry.ms, { dateFromMs, dateToMs })) {
        result.add(entry.photoId);
      }
    }
    return result;
  }

  removePhoto(photoId: string): void {
    this.clearPhotoData(photoId);
    this.revision++;
  }

  indexPhoto(record: PhotoRecord, metadataStore: MetadataStore): void {
    const photoId = record.id;
    this.clearPhotoData(photoId);

    const faces = getFacesStore().getByPhoto(photoId);
    for (const face of faces) {
      if (face.personId) {
        addToMapSet(this.photosByPerson, face.personId, photoId);
      }
    }
    if (faces.length > 0) this.photosWithFaces.add(photoId);

    for (const tag of collectTagsForPhoto(photoId, metadataStore)) {
      addToMapSet(this.photosByTag, tag, photoId);
    }

    const metadata = metadataStore.getForSummary(photoId);
    const ms = resolveDateTakenMs(record, metadata);
    if (Number.isFinite(ms) && ms > 0) {
      this.dateTakenMsByPhoto.set(photoId, ms);
      this.insertDateEntry(ms, photoId);
    }

    this.revision++;
  }

  private clearPhotoData(photoId: string): void {
    for (const [personId, set] of this.photosByPerson) {
      if (set.delete(photoId) && set.size === 0) this.photosByPerson.delete(personId);
    }
    for (const [tag, set] of this.photosByTag) {
      if (set.delete(photoId) && set.size === 0) this.photosByTag.delete(tag);
    }
    this.photosWithFaces.delete(photoId);
    if (this.dateTakenMsByPhoto.delete(photoId)) {
      this.dateEntries = this.dateEntries.filter((e) => e.photoId !== photoId);
    }
  }

  private insertDateEntry(ms: number, photoId: string): void {
    const entry = { ms, photoId };
    let lo = 0;
    let hi = this.dateEntries.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const cmp = this.dateEntries[mid]!;
      if (cmp.ms < ms || (cmp.ms === ms && cmp.photoId < photoId)) lo = mid + 1;
      else hi = mid;
    }
    this.dateEntries.splice(lo, 0, entry);
  }
}

export function rebuildFilterIndex(
  index: { forEachByLocation(locationId: string, fn: (record: PhotoRecord) => void): void },
  metadataStore: MetadataStore,
  activeLocationIds: Set<string>,
  hideLivePhotoCompanions: boolean,
): FilterIndex {
  const filterIndex = new FilterIndex();
  for (const locationId of activeLocationIds) {
    index.forEachByLocation(locationId, (record) => {
      if (hideLivePhotoCompanions && record.livePhotoRole === 'companion') return;
      filterIndex.indexPhoto(record, metadataStore);
    });
  }
  return filterIndex;
}

export function reindexPhotoInFilter(
  filterIndex: FilterIndex,
  record: PhotoRecord | undefined,
  metadataStore: MetadataStore,
  hideLivePhotoCompanions: boolean,
): void {
  if (!record) return;
  if (hideLivePhotoCompanions && record.livePhotoRole === 'companion') {
    filterIndex.removePhoto(record.id);
    return;
  }
  filterIndex.indexPhoto(record, metadataStore);
}
