import { HashStore } from '../hashStore';
import { useSqliteCatalog } from './library/storePlan';
import { initLibraryStore } from './library/init';
import { PhotoIndexSqlite } from './library/photoIndexSqlite';
import { MetadataStoreSqlite } from './library/metadataStoreSqlite';
import { resetRepositoriesForTests } from './repositories';

export type { HasEditsFn, GetMetadataFn, IndexChangeEntry } from './store';

let photoIndex: PhotoIndexSqlite | null = null;
let metadataStore: MetadataStoreSqlite | null = null;

function bindStores(index: PhotoIndexSqlite, metadata: MetadataStoreSqlite): void {
  index.bindMetadataStore(metadata);
  metadata.bindPhotoIndex(index);
}

export function createPhotoIndex(
  hashStore: HashStore,
  hasEdits: import('./store').HasEditsFn = () => false,
  getMetadata: import('./store').GetMetadataFn = () => undefined,
): PhotoIndexSqlite {
  if (!useSqliteCatalog()) {
    throw new Error('SQLite catalog is required');
  }
  initLibraryStore();
  const index = new PhotoIndexSqlite(hashStore);
  index.setHasEditsFn(hasEdits);
  index.setGetMetadataFn(getMetadata);
  if (!metadataStore) metadataStore = new MetadataStoreSqlite();
  bindStores(index, metadataStore);
  photoIndex = index;
  return index;
}

export function getMetadataStore(): MetadataStoreSqlite {
  if (!useSqliteCatalog()) {
    throw new Error('SQLite catalog is required');
  }
  initLibraryStore();
  if (!metadataStore) metadataStore = new MetadataStoreSqlite();
  if (photoIndex) bindStores(photoIndex, metadataStore);
  return metadataStore;
}

export function getPhotoIndexInstance(): PhotoIndexSqlite {
  if (!photoIndex) throw new Error('Photo index not initialized');
  return photoIndex;
}

export function rekeyMetadata(oldId: string, newId: string): void {
  getMetadataStore().rekey(oldId, newId);
}

export function resetCatalogStoresForTests(): void {
  photoIndex = null;
  metadataStore = null;
  resetRepositoriesForTests();
}

export type CatalogIndex = PhotoIndexSqlite;
export type CatalogMetadataStore = MetadataStoreSqlite;
