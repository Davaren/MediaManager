import { useEffect, useMemo, useState } from 'react';
import { api } from '../api';
import { confirmAsync } from '../lib/globalFeedback';
import { thumbUrl } from '../mediaUrls';
import type { TagReviewGroup } from '../shared/types';

const PHOTOS_PER_PAGE = 24;

interface Props {
  groups: TagReviewGroup[];
  onChanged: () => void;
  onOpenPhoto?: (photoId: string, opts?: { scopePhotoIds?: string[] }) => void;
}

export default function TagReviewCard({ groups, onChanged, onOpenPhoto }: Props) {
  const [index, setIndex] = useState(0);
  const [page, setPage] = useState(0);
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [saving, setSaving] = useState(false);

  const current = groups[index] ?? null;

  useEffect(() => {
    setPage(0);
    setSelected(new Set());
  }, [current?.tag]);

  useEffect(() => {
    setIndex((i) => Math.min(i, Math.max(0, groups.length - 1)));
  }, [groups.length]);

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

  const acceptAll = async () => {
    if (!current) return;
    setSaving(true);
    try {
      await api.acceptSuggestedTagsBatch({ tag: current.tag });
      onChanged();
    } finally {
      setSaving(false);
    }
  };

  const acceptSelected = async () => {
    if (!current || selected.size === 0) return;
    setSaving(true);
    try {
      await api.acceptSuggestedTagsBatch({ tag: current.tag, photoIds: [...selected] });
      onChanged();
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
    setSaving(true);
    try {
      await api.dismissSuggestedTagsBatch({ tag: current.tag, photoIds });
      onChanged();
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

  return (
    <div className="tag-review-card">
      <div className="tag-review-nav">
        <button
          type="button"
          className="button-secondary"
          disabled={index === 0}
          onClick={() => setIndex((i) => i - 1)}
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
          onClick={() => setIndex((i) => i + 1)}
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
              onClick={() => setIndex(i)}
            >
              {g.tag} ({g.photoCount})
            </button>
          </li>
        ))}
      </ul>

      <div className="tag-review-grid">
        {pagePhotoIds.map((photoId) => (
          <div key={photoId} className="tag-review-grid-item">
            <label className="tag-review-select">
              <input
                type="checkbox"
                checked={selected.has(photoId)}
                onChange={() => togglePhoto(photoId)}
              />
            </label>
            <button
              type="button"
              className="tag-review-photo"
              onClick={() =>
                onOpenPhoto?.(photoId, { scopePhotoIds: current.photoIds })
              }
            >
              <img src={thumbUrl(photoId)} alt="" loading="lazy" />
            </button>
          </div>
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
          Dismiss tag
        </button>
      </div>
    </div>
  );
}
