import type { PhotoIndex } from './store';
import {
  FilterIndex,
  rebuildFilterIndex,
  reindexPhotoInFilter,
} from './filterIndex';
import type { getMetadataStore } from './metadata';

type MetadataStore = ReturnType<typeof getMetadataStore>;

export { FilterIndex, rebuildFilterIndex, reindexPhotoInFilter };

export function rebuildFilterIndexForDeps(
  index: PhotoIndex,
  metadataStore: MetadataStore,
  activeLocationIds: Set<string>,
  hideLivePhotoCompanions: boolean,
): FilterIndex {
  return rebuildFilterIndex(index, metadataStore, activeLocationIds, hideLivePhotoCompanions);
}
