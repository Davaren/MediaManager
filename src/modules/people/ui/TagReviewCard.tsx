import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../../../api';
import { confirmAsync } from '../../../lib/globalFeedback';
import { usePhotoCellTap } from '../../../hooks/usePhotoCellTap';
import { thumbUrl } from '../../../mediaUrls';
import { resolveTagReviewIndex } from './reviewNavigation';
import type { AcceptTagsBatchResult, DismissTagsBatchResult, TagReviewGroup } from '../../../shared/types';
import type { ReviewPreviewSyncContext } from './reviewPreviewContext';

const PHOTOS_PER_PAGE = 24;

interface Props {
  groups: TagReviewGroup[];
  onChanged: (
    tag: string,
    affectedPhotoIds?: string[],
    result?: AcceptTagsBatchResult | DismissTagsBatchResult,
  ) => void;
  onOpenPhoto?: (photoId: string, opts?: { scopePhotoIds?: string[] }) => void;
  onPreviewPhoto?: (photoId: string, opts?: { scopePhotoIds?: string[] }) => void;
  onReviewContextChange?: (context: ReviewPreviewSyncContext) => void;
}

export default function TagReviewCard({
  groups,
  onChanged,
  onOpenPhoto,
  onPreviewPhoto,
  onReviewContextChange,
}: Props) {
  const [index, setIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);
  const currentTagRef = useRef<string | null>(null);
  const advanceAfterTagRef = useRef<string | null>(null);
  const indexRef = useRef(0);

  const groupsKey = useMemo(() => groups.map((g) => g.tag).join('\0'), [groups]);

  const selectIndex = useCallback(
    (nextIndex: number, list: TagReviewGroup[] = groups) => {
      const clamped = Math.max(0, Math.min(nextIndex, Math.max(0, list.length - 1)));
      currentTagRef.current = list[clamped]?.tag ?? null;
      indexRef.current = clamped;
      setIndex(clamped);
    },
    [groups],
  );

  useEffect(() => {
    const advanceFromTag = advanceAfterTagRef.current;
    if (advanceFromTag) {
      advanceAfterTagRef.current = null;
    }

    const resolved = resolveTagReviewIndex(groups, {
      trackedTag: currentTagRef.current,
      preferredIndex: indexRef.current,
      advanceFromTag,
    });

    currentTagRef.current = resolved.trackedTag;
    indexRef.current = resolved.index;
    setIndex(resolved.index);
  }, [groupsKey, groups]);

  const current = groups[index] ?? null;

  useEffect(() => {
    if (!current) {
      onReviewContextChange?.(null);
      return;
    }
    onReviewContextChange?.({ photoIds: current.photoIds });
  }, [current, onReviewContextChange]);

  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [current?.tag]);

  const pageCount = current ? Math.max(1, Math.ceil(current.photoIds.length / PHOTOS_PER_PAGE)) : 1;
  const pagePhotoIds = useMemo(() => {
    if (!current) return [];
    const start = page * PHOTOS_PER_PAGE;
    return current.photoIds.slice(start, start + PHOTOS_PER_PAGE);
  }, [current, page]);

  const togglePhoto = (photoId: string) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(photoId)) next.delete(photoId);
      else next.add(photoId);
      return next;
    });
  };

  const advanceAfterAction = (tag: string) => {
    advanceAfterTagRef.current = tag;
  };

  const acceptAll = async () => {
    if (!current) return;
    const tag = current.tag;
    setSaving(true);
    try {
      const result = await api.acceptSuggestedTagsBatch({ tag });
      advanceAfterAction(tag);
      onChanged(tag, undefined, result);
    } finally {
      setSaving(false);
    }
  };

  const acceptSelected = async () => {
    if (!current || selected.size === 0) return;
    const tag = current.tag;
    const photoIds = [...selected];
    setSaving(true);
    try {
      const result = await api.acceptSuggestedTagsBatch({ tag, photoIds });
      if (photoIds.length >= current.photoCount) {
        advanceAfterAction(tag);
      }
      onChanged(tag, photoIds, result);
    } finally {
      setSaving(false);
    }
  };

  const dismiss = async () => {
    if (!current) return;
    const photoIds = selected.size > 0 ? [...selected] : undefined;
    const label = photoIds
      ? `Dismiss "${current.tag}" for ${photoIds.length} selected photo(s)?`
      : `Dismiss "${current.tag}" for all ${current.photoCount} photos?`;
    if (!(await confirmAsync({ message: label }))) return;
    const tag = current.tag;
    setSaving(true);
    try {
      const result = await api.dismissSuggestedTagsBatch({ tag, photoIds });
      const clearsGroup = !photoIds || photoIds.length >= current.photoCount;
      if (clearsGroup) {
        advanceAfterAction(tag);
      }
      onChanged(tag, photoIds, result);
    } finally {
      setSaving(false);
    }
  };

  if (groups.length === 0) {
    return (
      <div className="tag-review-card tag-review-done">
        <p>No pending AI tags to review.</p>
      </div>
    );
  }

  if (!current) return null;

  const photoOpts = { scopePhotoIds: current.photoIds };
  const openPhoto = (photoId: string) => onOpenPhoto?.(photoId, photoOpts);
  const previewPhoto = (photoId: string) => onPreviewPhoto?.(photoId, photoOpts);

  return (
    <div className="tag-review-card">
      <div className="tag-review-nav">
        <button
          type="button"
          className="button-secondary"
          disabled={index === 0}
          onClick={() => selectIndex(index - 1)}
        >
          Previous tag
        </button>
        <span>
          Tag {index + 1} of {groups.length}
        </span>
        <button
          type="button"
          className="button-secondary"
          disabled={index >= groups.length - 1}
          onClick={() => selectIndex(index + 1)}
        >
          Next tag
        </button>
      </div>

      <h3 className="tag-review-title">
        &ldquo;{current.tag}&rdquo; — {current.photoCount} photo
        {current.photoCount === 1 ? '' : 's'}
        {current.avgConfidence != null && (
          <span className="tag-review-confidence">
            {' '}
            · {Math.round(current.avgConfidence * 100)}% avg confidence
          </span>
        )}
      </h3>

      <ul className="tag-review-sidebar">
        {groups.map((g, i) => (
          <li key={g.tag}>
            <button
              type="button"
              className={i === index ? 'active' : ''}
              onClick={() => selectIndex(i)}
            >
              {g.tag} ({g.photoCount})
            </button>
          </li>
        ))}
      </ul>

      <div className="tag-review-grid">
        {pagePhotoIds.map((photoId) => (
          <TagReviewPhotoCell
            key={photoId}
            photoId={photoId}
            selected={selected.has(photoId)}
            onToggle={() => togglePhoto(photoId)}
            onOpenPhoto={() => openPhoto(photoId)}
            onPreviewPhoto={() => previewPhoto(photoId)}
          />
        ))}
      </div>

      {pageCount > 1 && (
        <div className="face-cluster-pagination">
          <button
            type="button"
            className="button-secondary"
            disabled={page === 0}
            onClick={() => setPage((p) => p - 1)}
          >
            Previous
          </button>
          <span>
            Page {page + 1} of {pageCount}
          </span>
          <button
            type="button"
            className="button-secondary"
            disabled={page >= pageCount - 1}
            onClick={() => setPage((p) => p + 1)}
          >
            Next
          </button>
        </div>
      )}

      <div className="tag-review-actions">
        <button
          type="button"
          className="button-primary"
          disabled={saving}
          onClick={() => void acceptAll()}
        >
          Accept all {current.photoCount}
        </button>
        <button
          type="button"
          className="button-secondary"
          disabled={saving || selected.size === 0}
          onClick={() => void acceptSelected()}
        >
          Accept selected ({selected.size})
        </button>
        <button type="button" className="button-secondary" disabled={saving} onClick={() => void dismiss()}>
          {current.tag.toLowerCase() === 'nsfw' ? 'Mark as safe' : 'Dismiss tag'}
        </button>
      </div>
    </div>
  );
}

function TagReviewPhotoCell({
  photoId,
  selected,
  onToggle,
  onOpenPhoto,
  onPreviewPhoto,
}: {
  photoId: string;
  selected: boolean;
  onToggle: () => void;
  onOpenPhoto: () => void;
  onPreviewPhoto: () => void;
}) {
  const { handleClick, handleDoubleClick } = usePhotoCellTap(false);

  return (
    <div className="tag-review-grid-item">
      <label className="tag-review-select">
        <input type="checkbox" checked={selected} onChange={onToggle} />
      </label>
      <button
        type="button"
        className="tag-review-photo"
        onClick={(e) =>
          handleClick(photoId, e, {
            onSingle: onPreviewPhoto,
            onDouble: onOpenPhoto,
          })
        }
        onDoubleClick={() =>
          handleDoubleClick({
            onSingle: onPreviewPhoto,
            onDouble: onOpenPhoto,
          })
        }
      >
        <img src={thumbUrl(photoId)} alt="" loading="lazy" />
      </button>
    </div>
  );
}
