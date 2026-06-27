import { useCallback, useEffect, useState } from 'react';
import { useOrchestrationPublish } from '../../../orchestration/OrchestrationProvider';
import { useInvalidatePeopleQuery, usePeopleQuery, useReviewStatsQuery } from '../../../hooks/useDataQueries';
import { confirmAsync, toastError, toastInfo, toastSuccess } from '../../../lib/globalFeedback';
import PeopleListPane from './PeopleListPane';
import PersonDetailPane from './PersonDetailPane';
import PersonContextMenu, { type PersonContextMenuState } from './PersonContextMenu';
import EmptyState from '../../../components/ui/EmptyState';
import FaceThumb from './FaceThumb';
import type { PreviewPaneHandlers } from '../../../components/PreviewPane';
import type { ManagedLocation, PersonWithStats } from '../../../shared/types';
import type { PhotoGridHostActions } from '../../../shared/photoGridActions';

type PersonPhotoPreviewHandlers = Omit<PreviewPaneHandlers, 'onNavigate' | 'onClose' | 'onOpenFullscreen'>;

interface Props {
  locations: ManagedLocation[];
  personFilter?: string | null;
  onFilterPerson?: (personId: string | null) => void;
  onNavigateReview?: () => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
  photoPreviewHandlers?: PersonPhotoPreviewHandlers;
  photoGridHostActions?: PhotoGridHostActions;
  onEmbedPersonPhotos?: (photoIds: string[]) => void;
  onExportPersonPhotos?: (photoIds: string[]) => void;
  selectedPersonId?: string;
  onSelectPerson?: (personId: string | null) => void;
  drillIn?: boolean;
  onPersonDeleted?: () => void;
}

export default function PeoplePanel({
  locations,
  personFilter,
  onFilterPerson,
  onNavigateReview,
  onOpenPhoto,
  photoPreviewHandlers,
  photoGridHostActions,
  onEmbedPersonPhotos,
  onExportPersonPhotos,
  selectedPersonId,
  onSelectPerson,
  drillIn = false,
  onPersonDeleted,
}: Props) {
  const {
    data: people = [],
    isLoading,
    isError,
    error,
    refetch,
    isLoadingStats,
  } = usePeopleQuery({ fullStats: true });
  const { data: reviewStats } = useReviewStatsQuery();
  const invalidatePeople = useInvalidatePeopleQuery();
  const { registerHandlers, publish } = useOrchestrationPublish();
  const [contextMenu, setContextMenu] = useState<PersonContextMenuState | null>(null);
  const [mergingPerson, setMergingPerson] = useState<PersonWithStats | null>(null);
  const [exporting, setExporting] = useState(false);

  const reviewCount = reviewStats?.badgeCount ?? 0;

  const effectiveSelectedId = selectedPersonId ?? null;

  useEffect(() => {
    return registerHandlers({ invalidatePeopleQuery: invalidatePeople });
  }, [registerHandlers, invalidatePeople]);

  const handleChanged = async () => {
    publish(
      'catalog.peopleMutated',
      { reason: 'people-panel-changed', scope: 'people' },
      'client.peopleMutated',
    );
  };

  const selectedPerson = effectiveSelectedId
    ? people.find((p) => p.id === effectiveSelectedId) ?? null
    : null;

  const handleSelectPerson = (personId: string) => {
    onSelectPerson?.(personId);
  };

  const addPerson = async (name: string) => {
    const created = await api.createPerson(name);
    await handleChanged();
    handleSelectPerson(created.id);
  };

  const deletePerson = async (person: PersonWithStats) => {
    const ok = await confirmAsync({
      message: `Delete "${person.name}"? Their ${person.faceCount} face${person.faceCount === 1 ? '' : 's'} across ${person.photoCount} photo${person.photoCount === 1 ? '' : 's'} will become unknown again.`,
      destructive: true,
    });
    if (!ok) return;
    try {
      await api.deletePerson(person.id);
      if (effectiveSelectedId === person.id) {
        if (drillIn) onPersonDeleted?.();
        else onSelectPerson?.(null);
      }
      if (personFilter === person.id) onFilterPerson?.(null);
      await handleChanged();
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    }
  };

  const mergePerson = async (source: PersonWithStats, targetId: string) => {
    try {
      await api.mergePeople(source.id, targetId);
      setMergingPerson(null);
      if (effectiveSelectedId === source.id) {
        onSelectPerson?.(targetId);
      }
      if (personFilter === source.id) onFilterPerson?.(targetId);
      await handleChanged();
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    }
  };

  const exportPerson = async (person: PersonWithStats) => {
    if (person.photoCount === 0 || exporting) return;
    if (typeof api.exportPerson !== 'function') {
      toastError('Export is unavailable. Restart the app to load the latest version.');
      return;
    }
    setExporting(true);
    toastInfo(`Exporting ${person.name}…`);
    try {
      const result = await api.exportPerson(person.id);
      if (!result.rootDir) {
        toastInfo('Export cancelled.');
        return;
      }
      const errorLine =
        result.errors.length > 0
          ? ` ${result.errors.length} photo(s) failed.`
          : '';
      if (result.photos.failed > 0) {
        toastError(
          `Exported ${result.photos.saved} photo(s) to ${result.rootDir}.${errorLine}`,
        );
      } else {
        toastSuccess(
          `Exported ${result.photos.saved} photo(s) to ${result.rootDir}. Open index.html to browse offline.`,
        );
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setExporting(false);
    }
  };

  if (isError && people.length === 0) {
    return (
      <div className="people-panel">
        <div className="phone-error" role="alert">
          {error instanceof Error ? error.message : 'Failed to load people'}
        </div>
        <button type="button" className="button-secondary" onClick={() => void refetch()}>
          Retry
        </button>
      </div>
    );
  }

  if (isLoading && people.length === 0) {
    return <div className="people-panel loading">Loading people…</div>;
  }

  const mergeTargets = mergingPerson ? people.filter((p) => p.id !== mergingPerson.id && !p.isPlaceholder) : [];
  const showList = !drillIn || !effectiveSelectedId;
  const showDetail = !drillIn || !!effectiveSelectedId;

  return (
    <div
      className={[
        'people-panel',
        'people-layout',
        drillIn && effectiveSelectedId ? 'people-layout--detail-open' : '',
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {contextMenu && (
        <PersonContextMenu
          state={contextMenu}
          onClose={() => setContextMenu(null)}
          onViewPhotos={(p) => onFilterPerson?.(p.id)}
          onExport={(p) => void exportPerson(p)}
          onRename={(p) => handleSelectPerson(p.id)}
          onChooseThumbnail={() => handleSelectPerson(contextMenu.person.id)}
          onMerge={setMergingPerson}
          onDelete={(p) => void deletePerson(p)}
        />
      )}

      {mergingPerson && (
        <div
          className="people-merge-overlay"
          role="dialog"
          aria-modal="true"
          aria-labelledby="people-merge-title"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) setMergingPerson(null);
          }}
        >
          <div className="people-merge-dialog">
            <h4 id="people-merge-title">Merge {mergingPerson.name} into…</h4>
            <p className="people-merge-hint">
              All faces from {mergingPerson.name} will be assigned to the person you choose.{' '}
              {mergingPerson.name} will be removed.
            </p>
            {mergeTargets.length === 0 ? (
              <p className="people-empty">No other people to merge with.</p>
            ) : (
              <ul className="people-merge-list">
                {mergeTargets.map((target) => (
                  <li key={target.id}>
                    <button
                      type="button"
                      className="people-merge-target"
                      onClick={() => void mergePerson(mergingPerson, target.id)}
                    >
                      <FaceThumb personId={target.id} faceId={target.thumbnailFaceId} fallback={target.name} size="lg" />
                      <div className="people-item-body">
                        <span className="people-name">{target.name}</span>
                        <span className="people-count">
                          {target.photoCount} photo{target.photoCount === 1 ? '' : 's'}
                        </span>
                      </div>
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <button className="button-secondary" onClick={() => setMergingPerson(null)}>
              Cancel
            </button>
          </div>
        </div>
      )}

      {showList && (
        <PeopleListPane
          people={people}
          selectedId={effectiveSelectedId}
          reviewPendingCount={reviewCount}
          statsLoading={isLoadingStats}
          onSelect={handleSelectPerson}
          onFilterPerson={(id) => onFilterPerson?.(id)}
          onAddPerson={(name) => void addPerson(name)}
          onNavigateReview={onNavigateReview}
          onContextMenu={(person, e) => {
            e.preventDefault();
            setContextMenu({ person, x: e.clientX, y: e.clientY });
          }}
          onLongPress={(person) => {
            setContextMenu({ person, x: 0, y: 0, touch: true });
          }}
        />
      )}

      {showDetail && (
        <div className="people-detail-pane-wrap">
          {selectedPerson ? (
            <PersonDetailPane
              person={selectedPerson}
              locations={locations}
              onChanged={() => void handleChanged()}
              onFilterPerson={onFilterPerson}
              onNavigateReview={onNavigateReview}
              onOpenPhoto={onOpenPhoto}
              photoPreviewHandlers={photoPreviewHandlers}
              photoGridHostActions={photoGridHostActions}
              onEmbedPersonPhotos={onEmbedPersonPhotos}
              onExportPersonPhotos={onExportPersonPhotos}
              onMerge={setMergingPerson}
              onDelete={(p) => void deletePerson(p)}
              onExport={(p) => void exportPerson(p)}
            />
          ) : (
            !drillIn && (
              <EmptyState
                className="people-detail-empty-state"
                title="Select a person"
                description="Choose someone from the list to view their photos and faces, or add someone new."
              />
            )
          )}
        </div>
      )}

      {personFilter && (
        <button className="button-secondary people-clear-filter" onClick={() => onFilterPerson?.(null)}>
          Clear person filter
        </button>
      )}
    </div>
  );
}
