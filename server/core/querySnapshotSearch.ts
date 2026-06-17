import { PhotoSearchIndex } from '../../src/shared/searchIndex';
import { collectSearchFieldsForRecord } from './searchFields';
import type { PhotoRecord } from '../../src/shared/types';
import type { PhotoIndex } from './store';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export function rebuildSearchIndex(
  index: PhotoIndex,
  metadataStore: MetadataStore,
  activeLocationIds: Set<string>,
): PhotoSearchIndex {
  const searchIndex = new PhotoSearchIndex();
  for (const locationId of activeLocationIds) {
    index.forEachByLocation(locationId, (record) => {
      if (record.livePhotoRole === 'companion') return;
      const fields = collectSearchFieldsForRecord(record, metadataStore);
      searchIndex.indexPhoto(record.id, fields);
    });
  }
  return searchIndex;
}

export function reindexPhotoInSearch(
  searchIndex: PhotoSearchIndex,
  record: PhotoRecord,
  metadataStore: MetadataStore,
): void {
  if (record.livePhotoRole === 'companion') {
    searchIndex.removePhoto(record.id);
    return;
  }
  const fields = collectSearchFieldsForRecord(record, metadataStore);
  searchIndex.indexPhoto(record.id, fields);
}
