import type { MediaManagerDeps } from '../services/deps';
import { SqliteFilterIndex, SqliteSearchIndex, syncPhotoCatalogRow } from './queryIndex';
import { collectSearchFieldsForRecord } from '../searchFields';

export function syncLibraryCatalogFromIndex(
  deps: Pick<MediaManagerDeps, 'index' | 'metadataStore'>,
  activeLocationIds: Set<string>,
): void {
  for (const locationId of activeLocationIds) {
    deps.index.forEachByLocation(locationId, (record) => {
      syncPhotoCatalogRow(record, deps.metadataStore);
    });
  }
}

export function applyLibraryIndexChanges(
  deps: Pick<MediaManagerDeps, 'index' | 'metadataStore'>,
  sinceRevision: number,
  filterIndex: SqliteFilterIndex,
  searchIndex: SqliteSearchIndex,
  hideLivePhotoCompanions: boolean,
): void {
  for (const entry of deps.index.getChangesSince(sinceRevision)) {
    if (entry.type === 'remove') {
      searchIndex.removePhoto(entry.id);
      filterIndex.removePhoto(entry.id);
      continue;
    }
    const record = deps.index.get(entry.id);
    if (!record) continue;
    if (hideLivePhotoCompanions && record.livePhotoRole === 'companion') {
      searchIndex.removePhoto(record.id);
      filterIndex.removePhoto(record.id);
      continue;
    }
    syncPhotoCatalogRow(record, deps.metadataStore);
    const fields = collectSearchFieldsForRecord(record, deps.metadataStore);
    searchIndex.indexPhoto(record.id, fields);
    filterIndex.indexPhoto(record, deps.metadataStore);
  }
}
