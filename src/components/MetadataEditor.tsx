import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from '../api';
import { confirmAsync } from '../lib/globalFeedback';
import { useOrchestrationPublish } from '../orchestration/OrchestrationProvider';
import type { PhotoAnalysisSummary, PhotoGeoSummary, PhotoMetadata, PhotoMetadataUpdate } from '../shared/types';

interface Props {
  photoId: string;
  initial?: PhotoMetadata;
  geo?: PhotoGeoSummary;
  /** Compact analysis summary; when it changes, AI caption data is refetched. */
  analysisSummary?: PhotoAnalysisSummary;
  embedMetadataOnSave?: boolean;
  canEmbedToFile?: boolean;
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

function formatCoord(value?: number): string {
  return value !== undefined && Number.isFinite(value) ? String(value) : '';
}

function parseCoordInput(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : null;
}

export default function MetadataEditor({
  photoId,
  initial,
  geo,
  analysisSummary,
  embedMetadataOnSave = false,
  canEmbedToFile = false,
  onSaved,
}: Props) {
  const { publish } = useOrchestrationPublish();
  const [caption, setCaption] = useState(initial?.caption ?? '');
  const [tagsText, setTagsText] = useState(initial?.tags?.join(', ') ?? '');
  const [rating, setRating] = useState<number | undefined>(initial?.rating);
  const [notes, setNotes] = useState(initial?.notes ?? '');
  const [dateTaken, setDateTaken] = useState(toDateInputValue(initial?.dateTakenMs));
  const [gpsLat, setGpsLat] = useState(formatCoord(initial?.gpsLatitude ?? geo?.latitude));
  const [gpsLng, setGpsLng] = useState(formatCoord(initial?.gpsLongitude ?? geo?.longitude));
  const [gpsRemoved, setGpsRemoved] = useState(initial?.gpsCleared === true);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [suggestedTags, setSuggestedTags] = useState<string[]>([]);
  const [ollamaCaption, setOllamaCaption] = useState<string | null>(null);
  const [isNsfwFlagged, setIsNsfwFlagged] = useState(false);
  const [clearingNsfw, setClearingNsfw] = useState(false);
  const [embedding, setEmbedding] = useState(false);
  const saveTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const buildPatch = useCallback((): PhotoMetadataUpdate => {
    const tags = tagsText
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean);
    const patch: PhotoMetadataUpdate = {
      caption,
      tags,
      rating: rating ?? null,
      notes,
      dateTakenMs: fromDateInputValue(dateTaken),
    };
    if (gpsRemoved) {
      patch.gpsCleared = true;
      patch.gpsLatitude = null;
      patch.gpsLongitude = null;
    } else {
      const lat = parseCoordInput(gpsLat);
      const lng = parseCoordInput(gpsLng);
      if (lat !== null && lng !== null) {
        patch.gpsLatitude = lat;
        patch.gpsLongitude = lng;
        patch.gpsCleared = false;
      }
    }
    return patch;
  }, [caption, tagsText, rating, notes, dateTaken, gpsLat, gpsLng, gpsRemoved]);

  const hasEmbeddableFields = useMemo(() => {
    const patch = buildPatch();
    return Boolean(
      patch.caption?.trim() ||
        patch.notes?.trim() ||
        (patch.tags && patch.tags.length > 0) ||
        (patch.rating !== null && patch.rating !== undefined) ||
        patch.dateTakenMs,
    );
  }, [buildPatch]);

  useEffect(() => {
    setCaption(initial?.caption ?? '');
    setTagsText(initial?.tags?.join(', ') ?? '');
    setRating(initial?.rating);
    setNotes(initial?.notes ?? '');
    setDateTaken(toDateInputValue(initial?.dateTakenMs));
    setGpsLat(formatCoord(initial?.gpsLatitude ?? geo?.latitude));
    setGpsLng(formatCoord(initial?.gpsLongitude ?? geo?.longitude));
    setGpsRemoved(initial?.gpsCleared === true);
    setSaved(false);
  }, [
    photoId,
    initial?.caption,
    initial?.tags,
    initial?.rating,
    initial?.notes,
    initial?.dateTakenMs,
    initial?.gpsLatitude,
    initial?.gpsLongitude,
    initial?.gpsCleared,
    geo?.latitude,
    geo?.longitude,
  ]);

  useEffect(() => {
    void api.getPhotoAnalysis(photoId).then((detail) => {
      const existing = new Set((initial?.tags ?? []).map((t) => t.toLowerCase()));
      const suggested = detail?.analysis?.suggestedTags ?? [];
      setSuggestedTags(suggested.filter((t) => !existing.has(t.toLowerCase())));
      setOllamaCaption(detail?.analysis?.ollamaCaption ?? null);
      setIsNsfwFlagged(detail?.analysis?.isNsfw === true);
    });
  }, [photoId, initial?.tags, analysisSummary?.analyzedAt, analysisSummary?.hasAiCaption, analysisSummary?.isNsfw]);

  useEffect(
    () => () => {
      if (saveTimer.current) clearTimeout(saveTimer.current);
    },
    [],
  );

  const notifySaved = useCallback(() => {
    publish('ui.photoMetadataSaved', { photoId }, 'client.photoMetadataSaved');
    onSaved?.();
  }, [publish, photoId, onSaved]);

  const save = useCallback(async () => {
    setSaving(true);
    setSaveError(null);
    try {
      await api.updatePhotoMetadata(photoId, buildPatch());
      setSaved(true);
      notifySaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  }, [photoId, buildPatch, notifySaved]);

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
      notifySaved();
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
      notifySaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    }
  };

  const clearNsfwFlag = async () => {
    setClearingNsfw(true);
    setSaveError(null);
    try {
      await api.clearNsfwFlag({ photoIds: [photoId] });
      setIsNsfwFlagged(false);
      setSuggestedTags((prev) => prev.filter((t) => t.toLowerCase() !== 'nsfw'));
      notifySaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setClearingNsfw(false);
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
      notifySaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setSaving(false);
    }
  };

  const writeToFile = async () => {
    if (saveTimer.current) clearTimeout(saveTimer.current);
    if (
      !(await confirmAsync({
        message:
          'Embed metadata into the original file? Image files may be re-encoded, which can slightly change file size or quality.',
        destructive: true,
      }))
    ) {
      return;
    }
    setEmbedding(true);
    setSaveError(null);
    try {
      if (!saved) {
        await api.updatePhotoMetadata(photoId, buildPatch());
        setSaved(true);
      }
      const result = await api.embedPhotoMetadata(photoId);
      if (result.status === 'failed') {
        throw new Error(result.error ?? 'Could not embed metadata in file.');
      }
      if (result.status === 'skipped') {
        throw new Error(result.reason ?? 'Metadata could not be embedded in this file.');
      }
      notifySaved();
    } catch (err) {
      setSaveError(err instanceof Error ? err.message : String(err));
    } finally {
      setEmbedding(false);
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

      {isNsfwFlagged && (
        <div className="metadata-field metadata-nsfw-notice">
          <span>AI flagged this photo as NSFW</span>
          <button
            type="button"
            className="button-secondary"
            disabled={clearingNsfw}
            onClick={() => void clearNsfwFlag()}
          >
            {clearingNsfw ? 'Clearing…' : 'Mark as safe'}
          </button>
        </div>
      )}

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

      <div className="metadata-field preview-geo">
        <span>Location</span>
        {(geo?.displayName || geo?.city || geo?.country) && !gpsRemoved ? (
          <p className="preview-geo__place">
            {geo.displayName ?? [geo.city, geo.country].filter(Boolean).join(', ')}
          </p>
        ) : null}
        {!gpsRemoved ? (
          <div className="metadata-gps-row">
            <label>
              Latitude
              <input
                type="text"
                inputMode="decimal"
                value={gpsLat}
                onChange={(e) => {
                  setGpsLat(e.target.value);
                  scheduleSave();
                }}
              />
            </label>
            <label>
              Longitude
              <input
                type="text"
                inputMode="decimal"
                value={gpsLng}
                onChange={(e) => {
                  setGpsLng(e.target.value);
                  scheduleSave();
                }}
              />
            </label>
          </div>
        ) : (
          <p className="metadata-hint">GPS removed for this photo.</p>
        )}
        <div className="metadata-gps-actions">
          {parseCoordInput(gpsLat) !== null && parseCoordInput(gpsLng) !== null && !gpsRemoved ? (
            <a
              className="button-secondary"
              href={`https://www.openstreetmap.org/?mlat=${encodeURIComponent(gpsLat)}&mlon=${encodeURIComponent(gpsLng)}#map=15/${encodeURIComponent(gpsLat)}/${encodeURIComponent(gpsLng)}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Show on map
            </a>
          ) : null}
          {!gpsRemoved && (gpsLat || gpsLng || geo) ? (
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setGpsRemoved(true);
                setGpsLat('');
                setGpsLng('');
                scheduleSave();
              }}
            >
              Remove GPS
            </button>
          ) : gpsRemoved ? (
            <button
              type="button"
              className="button-secondary"
              onClick={() => {
                setGpsRemoved(false);
                setGpsLat(formatCoord(geo?.latitude));
                setGpsLng(formatCoord(geo?.longitude));
                scheduleSave();
              }}
            >
              Restore GPS
            </button>
          ) : null}
        </div>
      </div>

      <label className="metadata-field">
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

      <p className="metadata-hint">
        {embedMetadataOnSave
          ? 'Metadata is saved in the app and written to the file automatically.'
          : 'Metadata is saved in the app. Use Write to file to embed it in the original.'}
      </p>

      {canEmbedToFile ? (
        <div className="metadata-actions">
          <button
            type="button"
            className="button-secondary"
            disabled={!hasEmbeddableFields || saving || embedding}
            onClick={() => void writeToFile()}
          >
            {embedding ? 'Writing…' : 'Write to file'}
          </button>
        </div>
      ) : null}
    </div>
  );
}
