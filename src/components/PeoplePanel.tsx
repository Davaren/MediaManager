import { useCallback, useEffect, useState } from 'react';
import { api } from '../api';
import PeopleListPane from './PeopleListPane';
import PersonDetailPane from './PersonDetailPane';
import PersonContextMenu, { type PersonContextMenuState } from './PersonContextMenu';
import FaceThumb from './FaceThumb';
import type { PersonWithStats } from '../shared/types';

interface Props {
  personFilter?: string | null;
  onFilterPerson?: (personId: string | null) => void;
  onPhotosChanged?: () => void;
  onNavigateReview?: () => void;
  onOpenPhoto?: (
    photoId: string,
    opts?: { highlightFaceIds?: string[]; scopePhotoIds?: string[] },
  ) => void;
}

export default function PeoplePanel({
  personFilter,
  onFilterPerson,
  onPhotosChanged,
  onNavigateReview,
  onOpenPhoto,
}: Props) {
  const [people, setPeople] = useState<PersonWithStats[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reviewCount, setReviewCount] = useState(0);
  const [contextMenu, setContextMenu] = useState<PersonContextMenuState | null>(null);
  const [mergingPerson, setMergingPerson] = useState<PersonWithStats | null>(null);

  const loadPeople = useCallback(async () => {
    setLoading(true);
    try {
      const [list, stats] = await Promise.all([api.listPeople(), api.getReviewQueueStats()]);
      setPeople(list);
      setReviewCount(stats.badgeCount);
      if (selectedId && !list.some((p) => p.id === selectedId)) {
        setSelectedId(null);
      }
    } finally {
      setLoading(false);
    }
  }, [selectedId]);

  useEffect(() => {
    void loadPeople();
  }, [loadPeople]);

  useEffect(
    () =>
      api.onReviewQueueReady((payload) => {
        setReviewCount(payload.badgeCount);
      }),
    [],
  );

  useEffect(
    () =>
      api.onPhotosChanged(() => {
        void loadPeople();
      }),
    [loadPeople],
  );

  const handleChanged = async () => {
    await loadPeople();
    onPhotosChanged?.();
  };

  const selectedPerson = people.find((p) => p.id === selectedId) ?? null;

  const addPerson = async (name: string) => {
    const created = await api.createPerson(name);
    await handleChanged();
    setSelectedId(created.id);
  };

  const deletePerson = async (person: PersonWithStats) => {
    const ok = window.confirm(
      `Delete "${person.name}"? Their ${person.faceCount} face${person.faceCount === 1 ? '' : 's'} across ${person.photoCount} photo${person.photoCount === 1 ? '' : 's'} will become unknown again.`,
    );
    if (!ok) return;
    try {
      await api.deletePerson(person.id);
      if (selectedId === person.id) setSelectedId(null);
      if (personFilter === person.id) onFilterPerson?.(null);
      await handleChanged();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  const mergePerson = async (source: PersonWithStats, targetId: string) => {
    try {
      await api.mergePeople(source.id, targetId);
      setMergingPerson(null);
      if (selectedId === source.id) setSelectedId(targetId);
      if (personFilter === source.id) onFilterPerson?.(targetId);
      await handleChanged();
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  if (loading && people.length === 0) {
    return <div className="people-panel loading">Loading people…</div>;
  }

  const mergeTargets = mergingPerson ? people.filter((p) => p.id !== mergingPerson.id && !p.isPlaceholder) : [];

  return (
    <div className="people-panel people-layout">
      {contextMenu && (
        <PersonContextMenu
          state={contextMenu}
          onClose={() => setContextMenu(null)}
          onViewPhotos={(p) => onFilterPerson?.(p.id)}
          onRename={(p) => setSelectedId(p.id)}
          onChooseThumbnail={() => setSelectedId(contextMenu.person.id)}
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
                      <FaceThumb faceId={target.thumbnailFaceId} fallback={target.name} size="lg" />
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

      <PeopleListPane
        people={people}
        selectedId={selectedId}
        reviewPendingCount={reviewCount}
        onSelect={setSelectedId}
        onFilterPerson={(id) => onFilterPerson?.(id)}
        onAddPerson={(name) => void addPerson(name)}
        onNavigateReview={onNavigateReview}
      />

      <div className="people-detail-pane-wrap">
        {selectedPerson ? (
          <PersonDetailPane
            person={selectedPerson}
            onChanged={() => void handleChanged()}
            onFilterPerson={onFilterPerson}
            onNavigateReview={onNavigateReview}
            onOpenPhoto={onOpenPhoto}
            onMerge={setMergingPerson}
            onDelete={(p) => void deletePerson(p)}
          />
        ) : (
          <div className="people-detail-empty-state">
            <p>Select a person to view their photos and faces, or add someone new.</p>
          </div>
        )}
      </div>

      {personFilter && (
        <button className="button-secondary people-clear-filter" onClick={() => onFilterPerson?.(null)}>
          Clear person filter
        </button>
      )}
    </div>
  );
}
