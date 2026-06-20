import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { toastError, toastSuccess } from '../lib/globalFeedback';
import LikenessPresetControl, { likenessStateFromSettings } from './LikenessPresetControl';
import type { AiSettings, LikenessPreset, ReviewPreviewOptions, UnifiedReviewQueue } from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import {
  likenessSettingsPatch,
  likenessValuesFromPreset,
  type LikenessValues,
} from '../shared/likenessPresets';

export interface ReviewStatsSnapshot {
  stats: UnifiedReviewQueue['stats'];
  faceGroups: number;
}

interface Props {
  settings: AiSettings;
  savedStats?: ReviewStatsSnapshot | null;
  onApply: (patch: Partial<AiSettings>) => Promise<void>;
  onClose?: () => void;
}

function formatReviewStats(snapshot: ReviewStatsSnapshot): string {
  return `${snapshot.stats.unassignedFaces} unassigned faces · ${snapshot.stats.suggestedMatches} suggested matches · ${snapshot.faceGroups} groups`;
}

export default function LikenessTuningPanel({
  settings,
  savedStats,
  onApply,
  onClose,
}: Props) {
  const merged = { ...DEFAULT_AI_SETTINGS, ...settings };
  const initial = likenessStateFromSettings(merged);
  const [preset, setPreset] = useState<LikenessPreset>(initial.preset);
  const [draft, setDraft] = useState<LikenessValues>(initial.values);
  const [previewStats, setPreviewStats] = useState<ReviewStatsSnapshot | null>(null);
  const [previewLoading, setPreviewLoading] = useState(true);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [applying, setApplying] = useState(false);
  const [applied, setApplied] = useState(false);
  const previewRequestRef = useRef(0);
  const skipSettingsSyncRef = useRef(false);
  const hasPreviewStatsRef = useRef(false);

  useEffect(() => {
    hasPreviewStatsRef.current = previewStats !== null;
  }, [previewStats]);

  useEffect(() => {
    if (skipSettingsSyncRef.current) {
      skipSettingsSyncRef.current = false;
      return;
    }
    const next = likenessStateFromSettings({ ...DEFAULT_AI_SETTINGS, ...settings });
    setPreset(next.preset);
    setDraft(next.values);
    setApplied(false);
  }, [
    settings.likenessPreset,
    settings.faceClusterThreshold,
    settings.faceMatchMinScore,
    settings.faceMatchMinMargin,
  ]);

  useEffect(() => {
    const requestId = ++previewRequestRef.current;
    const timer = window.setTimeout(() => {
      setPreviewError(null);
      if (!hasPreviewStatsRef.current) {
        setPreviewLoading(true);
      }
      const preview: ReviewPreviewOptions = {
        clusterThreshold: draft.faceClusterThreshold,
        matchMinScore: draft.faceMatchMinScore,
        matchMinMargin: draft.faceMatchMinMargin,
      };
      void api
        .getFaceReviewQueue(preview)
        .then((queue) => {
          if (requestId !== previewRequestRef.current) return;
          const snapshot = { stats: queue.stats, faceGroups: queue.faces.length };
          setPreviewStats(snapshot);
        })
        .catch((err) => {
          if (requestId !== previewRequestRef.current) return;
          setPreviewError(err instanceof Error ? err.message : String(err));
        })
        .finally(() => {
          if (requestId === previewRequestRef.current) {
            setPreviewLoading(false);
          }
        });
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft]);

  const handlePresetChange = (nextPreset: LikenessPreset, values: LikenessValues) => {
    setApplied(false);
    setPreset(nextPreset);
    setDraft(values);
  };

  const handleValuesChange = (values: LikenessValues) => {
    setApplied(false);
    setPreset('custom');
    setDraft(values);
  };

  const reset = () => {
    setApplied(false);
    const values = likenessValuesFromPreset('balanced');
    setPreset('balanced');
    setDraft(values);
  };

  const apply = async () => {
    setApplying(true);
    setApplied(false);
    skipSettingsSyncRef.current = true;
    try {
      await onApply(likenessSettingsPatch(preset, draft));
      setApplied(true);
      toastSuccess('Likeness settings saved');
    } catch (err) {
      skipSettingsSyncRef.current = false;
      toastError(err instanceof Error ? err.message : String(err));
    } finally {
      setApplying(false);
    }
  };

  return (
    <div className="likeness-tuning-panel">
      <div className="likeness-tuning-header">
        <h4>Likeness tuning</h4>
        {onClose && (
          <button type="button" className="button-secondary likeness-tuning-close" onClick={onClose}>
            Close
          </button>
        )}
      </div>
      <p className="likeness-tuning-hint">
        Choose a preset or switch to Custom to fine-tune. Preview updates as you change settings; click
        Apply to save.
      </p>

      <LikenessPresetControl
        preset={preset}
        values={draft}
        onPresetChange={handlePresetChange}
        onValuesChange={handleValuesChange}
        useSliders
      />

      <div className="likeness-preview-stats" aria-live="polite">
        {savedStats && (
          <p>
            <strong>Current:</strong> {formatReviewStats(savedStats)}
          </p>
        )}
        <p>
          <strong>Preview:</strong>{' '}
          {previewError ? (
            <span className="likeness-preview-error">{previewError}</span>
          ) : previewStats ? (
            formatReviewStats(previewStats)
          ) : previewLoading ? (
            'Estimating…'
          ) : (
            '—'
          )}
        </p>
      </div>

      <div className="likeness-tuning-actions">
        <button
          type="button"
          className="button-primary"
          disabled={applying}
          onClick={() => void apply()}
        >
          {applying ? 'Applying…' : 'Apply & save'}
        </button>
        <button type="button" className="button-secondary" disabled={applying} onClick={reset}>
          Reset to balanced
        </button>
        {applied && !applying && (
          <span className="likeness-apply-feedback">Settings saved.</span>
        )}
      </div>
    </div>
  );
}
