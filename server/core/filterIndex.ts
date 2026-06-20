import type { PhotoRecord } from '../../src/shared/types';
import { photoDateInRange } from '../../src/shared/dateRangeQuery';
import { assignedPeopleCount } from '../../src/shared/assignedPeopleCount';
import { resolveDateTakenMs } from '../../src/shared/photoDate';
import type { GeoBounds } from '../../src/shared/types';
import { fieldsMatchSearchQuery } from '../../src/shared/searchIndexCore';
import { getAnalysisStore } from './ai/analysisStore';
import { getFacesStore } from './ai/facesStore';
import type { getMetadataStore } from './metadata';
import { intersectSets, unionSets } from './query/setOps';
import type { PersonMatchMode, QueryFilterIndex, TagMatchMode } from './query/queryFilterIndex';

export type { PersonMatchMode } from './query/queryFilterIndex';
export { intersectSets, unionSets } from './query/setOps';

type MetadataStore = ReturnType<typeof getMetadataStore>;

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

function captionFieldsForPhoto(photoId: string, metadataStore: MetadataStore): string[] {
  const metadata = metadataStore.getForSummary(photoId);
  const parts: string[] = [];
  if (metadata?.caption) parts.push(metadata.caption.toLowerCase());
  if (metadata?.notes) parts.push(metadata.notes.toLowerCase());
  const analysis = getAnalysisStore().get(photoId);
  if (analysis?.ollamaCaption) parts.push(analysis.ollamaCaption.toLowerCase());
  return parts;
}

export class FilterIndex implements QueryFilterIndex {
  private photosByPerson = new Map<string, Set<string>>();
  private photosByTag = new Map<string, Set<string>>();
  private photosByAssignedCount = new Map<number, Set<string>>();
  private photosByRating = new Map<number, Set<string>>();
  private captionFieldsByPhoto = new Map<string, string[]>();
  private photosWithFaces = new Set<string>();
  private dateTakenMsByPhoto = new Map<string, number>();
  private dateEntries: { ms: number; photoId: string }[] = [];
  revision = 0;

  clear(): void {
    this.photosByPerson.clear();
    this.photosByTag.clear();
    this.photosByAssignedCount.clear();
    this.photosByRating.clear();
    this.captionFieldsByPhoto.clear();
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

  getPhotosForTags(tags: string[], tagMatch: TagMatchMode = 'all'): Set<string> {
    if (tags.length === 0) return new Set();
    const sets = tags.map((t) => new Set(this.photosByTag.get(t.toLowerCase()) ?? []));
    return tagMatch === 'all' ? intersectSets(sets) : unionSets(sets);
  }

  getPhotosWithAssignedPeopleCount(count: number): Set<string> {
    return new Set(this.photosByAssignedCount.get(count) ?? []);
  }

  getPhotosInRatingRange(min?: number, max?: number): Set<string> {
    if (min === undefined && max === undefined) return new Set();
    const lo = min ?? 1;
    const hi = max ?? 5;
    const result = new Set<string>();
    for (let r = lo; r <= hi; r++) {
      const set = this.photosByRating.get(r);
      if (set) for (const id of set) result.add(id);
    }
    return result;
  }

  getPhotosForCaptionSearch(query: string): Set<string> {
    const trimmed = query.trim();
    if (!trimmed) return new Set();
    const result = new Set<string>();
    for (const [photoId, fields] of this.captionFieldsByPhoto) {
      if (fields.length > 0 && fieldsMatchSearchQuery(fields, trimmed)) {
        result.add(photoId);
      }
    }
    return result;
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

  getPhotosWithGeo(_hasGeo: boolean): Set<string> {
    return new Set();
  }

  getPhotosByPlaceIds(_placeIds: string[]): Set<string> {
    return new Set();
  }

  getPhotosMatchingPlaceSearch(_query: string): Set<string> {
    return new Set();
  }

  getPhotosInGeoBounds(_bounds: GeoBounds): Set<string> {
    return new Set();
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

    const count = assignedPeopleCount(faces);
    if (count > 0) addToMapSet(this.photosByAssignedCount, count, photoId);

    for (const tag of collectTagsForPhoto(photoId, metadataStore)) {
      addToMapSet(this.photosByTag, tag, photoId);
    }

    const metadata = metadataStore.getForSummary(photoId);
    const captionFields = captionFieldsForPhoto(photoId, metadataStore);
    if (captionFields.length > 0) {
      this.captionFieldsByPhoto.set(photoId, captionFields);
    }

    const rating = metadata?.rating;
    if (rating != null && rating >= 1 && rating <= 5) {
      addToMapSet(this.photosByRating, rating, photoId);
    }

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
    for (const [count, set] of this.photosByAssignedCount) {
      if (set.delete(photoId) && set.size === 0) this.photosByAssignedCount.delete(count);
    }
    for (const [rating, set] of this.photosByRating) {
      if (set.delete(photoId) && set.size === 0) this.photosByRating.delete(rating);
    }
    this.captionFieldsByPhoto.delete(photoId);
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
