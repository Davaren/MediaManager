import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { PhotoAnalysisSummary, PhotoMetadata, PhotoMetadataUpdate } from '../shared/types';

interface Props {
  photoId: string;
  initial?: PhotoMetadata;
  /** Compact analysis summary; when it changes, AI caption data is refetched. */
  analysisSummary?: PhotoAnalysisSummary;
  onSaved?: () => void;
}

function toDateInputValue(ms?: number): string {
  if (!ms) return '';
  const d = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

function fromDateInputValue(value: string): number | null {
  if (!value) return null;
  const ms = new Date(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

export default function MetadataEditor({ photoId, initial, analysisSummary, onSaved }: Props) {
  const [caption, setCaption] = useState(initial?.caption ?? '');
  const [tagsText, setTagsText] = useState(initial?.tags?.join(', ') ?? '');
  const [rating, setRating] = useState<number | undefined>(initial?.rating);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [dateTaken, setDateTaken] = useState(toDateInputValue(initial?.dateTakenMs));
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [ollamaCaption, setOllamaCaption] = useState<string | null>(null);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setCaption(initial?.caption ?? '');
    setTagsText(initial?.tags?.join(', ') ?? '');
    setRating(initial?.rating);
    setNotes(initial?.notes ?? '');
    setDateTaken(toDateInputValue(initial?.dateTakenMs));
    setSaved(false);
  }, [
    photoId,
    initial?.caption,
    initial?.tags,
    initial?.rating,
    initial?.notes,
    initial?.dateTakenMs,
  ]);

  useEffect(() => {
    void api.getPhotoAnalysis(photoId).then((detail) => {
      const existing = new Set((initial?.tags ?? []).map((t) => t.toLowerCase()));
      const suggested = detail?.analysis?.suggestedTags ?? [];
      setSuggestedTags(suggested.filter((t) => !existing.has(t.toLowerCase())));
      setOllamaCaption(detail?.analysis?.ollamaCaption ?? null);
    });
  }, [photoId, initial?.tags, analysisSummary?.analyzedAt, analysisSummary?.hasAiCaption]);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const buildPatch = useCallback((): PhotoMetadataUpdate => {
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    return {
      caption,
      tags,
      rating: rating ?? null,
      notes,
      dateTakenMs: fromDateInputValue(dateTaken),
    };
  }, [caption, tagsText, rating, notes, dateTaken]);

  const save = useCallback(async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.updatePhotoMetadata(photoId, buildPatch());
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [photoId, buildPatch, onSaved]);

  const scheduleSave = useCallback(() => {
    setSaved(false);
    if (saveTimer.current) clearTimeout(saveTimer.current);
    saveTimer.current = setTimeout(() => void save(), 600);
  }, [save]);

  const setRatingValue = (value: number) => {
    setRating((prev) => (prev === value ? undefined : value));
    scheduleSave();
  };

  const acceptTag = async (tag: string) => {
    setSaveError(null);
    try {
      await api.acceptSuggestedTags({ photoId, tags: [tag] });
      setSuggestedTags((prev) => prev.filter((t) => t !== tag));
      const current = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      if (!current.includes(tag)) {
        setTagsText([...current, tag].join(', '));
      }
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  };

  const acceptAllTags = async () => {
    if (suggestedTags.length === 0) return;
    setSaveError(null);
    try {
      await api.acceptSuggestedTags({ photoId, tags: suggestedTags });
      const current = tagsText
        .split(',')
        .map((t) => t.trim())
        .filter(Boolean);
      const merged = [...new Set([...current, ...suggestedTags])];
      setTagsText(merged.join(', '));
      setSuggestedTags([]);
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  };

  const useAiCaption = async () => {
    if (!ollamaCaption) return;
    if (saveTimer.current) clearTimeout(saveTimer.current);
    setCaption(ollamaCaption);
    setSaving(true);
    setSaved(false);
    setSaveError(null);
    try {
      await api.updatePhotoMetadata(photoId, { ...buildPatch(), caption: ollamaCaption });
      setSaved(true);
      onSaved?.();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="metadata-editor" id="preview-metadata">
      <div className="metadata-heading-row">
        <h3 className="metadata-heading">Metadata</h3>
        <span className="metadata-save-status">
          {saving ? 'Saving…' : saved ? 'Saved' : ''}
        </span>
      </div>

      {saveError && (
        <p className="metadata-error" role="alert">
          {saveError}
        </p>
      )}

      <label className="metadata-field">
        <span>Caption</span>
        <input
          type="text"
          value={caption}
          placeholder="Add a caption"
          onChange={(e) => {
            setCaption(e.target.value);
            scheduleSave();
          }}
        />
        {ollamaCaption && (
          <div className="metadata-ai-caption-block">
            <p className="metadata-ai-caption-preview">{ollamaCaption}</p>
            <button
              type="button"
              className="button-secondary metadata-ai-caption"
              onClick={() => void useAiCaption()}
            >
              Use AI caption
            </button>
          </div>
        )}
      </label>

      {suggestedTags.length > 0 && (
        <div className="metadata-field">
          <span>Suggested tags</span>
          <div className="tag-chips">
            {suggestedTags.map((tag) => (
              <button key={tag} type="button" className="tag-chip tag-chip--suggested" onClick={() => void acceptTag(tag)}>
                + {tag}
              </button>
            ))}
            <button type="button" className="tag-chip tag-chip--accept-all" onClick={() => void acceptAllTags()}>
              Accept all
            </button>
          </div>
        </div>
      )}

      <label className="metadata-field">
        <span>Tags</span>
        <input
          type="text"
          value={tagsText}
          placeholder="vacation, family"
          onChange={(e) => {
            setTagsText(e.target.value);
            setSaved(false);
          }}
          onBlur={() => {
            if (saveTimer.current) clearTimeout(saveTimer.current);
            void save();
          }}
        />
      </label>

      <div className="metadata-field">
        <span>Rating</span>
        <div className="metadata-rating" role="group" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((star) => (
            <button
              key={star}
              type="button"
              className={`metadata-star${rating !== undefined && star <= rating ? ' active' : ''}`}
              aria-label={`${star} star${star === 1 ? '' : 's'}`}
              aria-pressed={rating !== undefined && star <= rating}
              onClick={() => setRatingValue(star)}
            >
              ★
            </button>
          ))}
          {rating !== undefined && (
            <button
              type="button"
              className="metadata-clear-rating"
              onClick={() => {
                setRating(undefined);
                scheduleSave();
              }}
            >
              Clear
            </button>
          )}
        </div>
      </div>

      <label className="metadata-field">
        <span>Date taken</span>
        <input
          type="datetime-local"
          value={dateTaken}
          onChange={(e) => {
            setDateTaken(e.target.value);
            scheduleSave();
          }}
        />
      </label>

      <label className="metadata-field">
        <span>Notes</span>
        <textarea
          rows={3}
          value={notes}
          placeholder="Add notes"
          onChange={(e) => {
            setNotes(e.target.value);
            scheduleSave();
          }}
        />
      </label>

      <p className="metadata-hint">Metadata is saved in the app and is not written into the file.</p>
    </div>
  );
}
