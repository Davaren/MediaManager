import type { ReactNode, Ref } from 'react';
import { useEffect, useRef } from 'react';
import PhotoGrid from './PhotoGrid';
import ViewLoading from './ViewLoading';
import { useLibraryGrid, type LibraryGridController, type UseLibraryGridResult } from '@kernel/library-grid';
import type { PhotosQueryOptions, PhotoSection, PhotoSummary } from '../shared/types';
import type { LibraryViewMode } from '../shared/viewMode';

export type WindowedMediaGridStore = LibraryGridController & {
  loading: boolean;
  loadingWindow: boolean;
  filterKey: string;
  sectionBoundaries: UseLibraryGridResult['sectionBoundaries'];
  getPhotoAt: UseLibraryGridResult['getPhotoAt'];
  ensureLoadedIndex: UseLibraryGridResult['ensureLoadedIndex'];
};

export interface WindowedMediaGridProps {
  queryOptions: PhotosQueryOptions;
  enabled?: boolean;
  viewMode: LibraryViewMode;
  store?: WindowedMediaGridStore;

  selectedPhotoId?: string | null;
  selectedIds?: Set<string>;
  resolveSelectionId?: (photo: PhotoSummary) => string;
  similarDistances?: Map<string, number>;
  onPreview: (photoId: string) => void;
  onEditMetadata?: (photoId: string) => void;
  onOpen: (photoId: string) => void;
  onSelect?: (
    photo: PhotoSummary,
    flatIndex: number,
    modifiers: { ctrl: boolean; shift: boolean; replace?: boolean },
  ) => void;
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSendToFolder?: (photoIds: string[]) => void;
  onAiAnalyze?: (photoIds: string[]) => void;
  onRepair?: (photoId: string) => void;
  onStraighten?: (photoIds: string[]) => void;
  onRestoreStraighten?: (photoId: string) => void;
  onDeleteSelected?: (photoIds: string[]) => void;
  onSlideshow?: (photoIds: string[], startAtId: string) => void;
  onViewInMessages?: (link: import('../shared/types').PhoneMessageLink) => void;
  onDownloadBackup?: (photoIds: string[]) => void;
  isDownloadablePhoto?: (photo: PhotoSummary) => boolean;
  isDeletablePhoto?: (photo: PhotoSummary) => boolean;

  renderEmpty?: (ctx: { total: number; loading: boolean }) => ReactNode;
  renderLoading?: () => ReactNode;
  className?: string;
  lazyFetchEnabled?: boolean;
  gridRef?: Ref<LibraryGridController>;
}

function DefaultLoading() {
  return (
    <div className="library-loading">
      <ViewLoading />
      <div className="skeleton-grid" aria-hidden>
        {Array.from({ length: 12 }, (_, i) => (
          <div key={i} className="skeleton-cell" />
        ))}
      </div>
    </div>
  );
}

function DefaultEmpty() {
  return (
    <div className="empty-state empty-state-filtered">
      <h2>No matching media</h2>
      <p>Nothing matches the current filters.</p>
    </div>
  );
}

const EMPTY_GRID_SECTIONS: PhotoSection[] = [];

export default function WindowedMediaGrid({
  queryOptions,
  enabled = true,
  viewMode,
  store: injectedStore,
  renderEmpty,
  renderLoading,
  className,
  lazyFetchEnabled = true,
  gridRef,
  ...gridProps
}: WindowedMediaGridProps) {
  const internalStore = useLibraryGrid(queryOptions, enabled && !injectedStore);
  const store: WindowedMediaGridStore = injectedStore ?? internalStore;
  const hasShownGridRef = useRef(false);

  useEffect(() => {
    if (!gridRef || typeof gridRef === 'function') return;
    (gridRef as React.MutableRefObject<LibraryGridController | null>).current = store;
    return () => {
      (gridRef as React.MutableRefObject<LibraryGridController | null>).current = null;
    };
  }, [gridRef, store]);

  const sectionBoundaries = injectedStore
    ? injectedStore.sectionBoundaries
    : internalStore.sectionBoundaries;

  const filterKey = injectedStore ? injectedStore.filterKey : internalStore.filterKey;

  const showInitialLoading =
    !hasShownGridRef.current &&
    store.loading &&
    store.total === 0 &&
    store.loadedCount === 0;

  if (showInitialLoading) {
    return <>{renderLoading?.() ?? <DefaultLoading />}</>;
  }

  if (store.total === 0) {
    return <>{renderEmpty?.({ total: 0, loading: store.loading }) ?? <DefaultEmpty />}</>;
  }

  hasShownGridRef.current = true;

  return (
    <div className={className ?? 'library-body'}>
      <PhotoGrid
        sections={EMPTY_GRID_SECTIONS}
        sectionBoundaries={sectionBoundaries}
        getPhotoAt={store.getPhotoAt}
        viewMode={viewMode}
        totalCount={store.total}
        loadedCount={store.loadedCount}
        loadingMore={store.loadingWindow}
        resetScrollKey={filterKey}
        sessionId={store.sessionId}
        cellRevision={store.cellRevision}
        onEnsurePage={lazyFetchEnabled ? store.ensurePage : undefined}
        onEvictOutside={lazyFetchEnabled ? store.evictOutside : undefined}
        onEnsureLoaded={lazyFetchEnabled ? store.ensureLoadedIndex : undefined}
        lazyFetchEnabled={lazyFetchEnabled}
        {...gridProps}
      />
    </div>
  );
}
