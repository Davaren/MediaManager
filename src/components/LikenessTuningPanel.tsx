import { useEffect, useState } from 'react';
import { api } from '../api';
import LikenessPresetControl, { likenessStateFromSettings } from './LikenessPresetControl';
import type { AiSettings, LikenessPreset, ReviewPreviewOptions, UnifiedReviewQueue } from '../shared/types';
import { DEFAULT_AI_SETTINGS } from '../shared/types';
import {
  likenessSettingsPatch,
  likenessValuesFromPreset,
  type LikenessValues,
} from '../shared/likenessPresets';

interface Props {
  settings: AiSettings;
  onApply: (ai: AiSettings) => void;
  onPreviewChange?: (queue: UnifiedReviewQueue) => void;
  onClose?: () => void;
}

export default function LikenessTuningPanel({
  settings,
  onApply,
  onPreviewChange,
  onClose,
}: Props) {
  const merged = { ...DEFAULT_AI_SETTINGS, ...settings };
  const initial = likenessStateFromSettings(merged);
  const [preset, setPreset] = useState<LikenessPreset>(initial.preset);
  const [draft, setDraft] = useState<LikenessValues>(initial.values);
  const [previewStats, setPreviewStats] = useState<{ stats: UnifiedReviewQueue['stats']; faceGroups: number } | null>(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    const next = likenessStateFromSettings({ ...DEFAULT_AI_SETTINGS, ...settings });
    setPreset(next.preset);
    setDraft(next.values);
  }, [
    settings.likenessPreset,
    settings.faceClusterThreshold,
    settings.faceMatchMinScore,
    settings.faceMatchMinMargin,
  ]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(true);
      const preview: ReviewPreviewOptions = {
        clusterThreshold: draft.faceClusterThreshold,
        matchMinScore: draft.faceMatchMinScore,
        matchMinMargin: draft.faceMatchMinMargin,
      };
      void api
        .getFaceReviewQueue(preview)
        .then((queue) => {
          setPreviewStats({ stats: queue.stats, faceGroups: queue.faces.length });
          onPreviewChange?.(queue);
        })
        .finally(() => setLoading(false));
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, onPreviewChange]);

  const handlePresetChange = (nextPreset: LikenessPreset, values: LikenessValues) => {
    setPreset(nextPreset);
    setDraft(values);
  };

  const handleValuesChange = (values: LikenessValues) => {
    setPreset('custom');
    setDraft(values);
  };

  const reset = () => {
    const values = likenessValuesFromPreset('balanced');
    setPreset('balanced');
    setDraft(values);
  };

  const apply = () => {
    onApply({
      ...merged,
      ...likenessSettingsPatch(preset, draft),
    });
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

      {previewStats && (
        <p className="likeness-preview-stats">
          {loading ? 'Updating preview…' : (
            <>
              Preview: {previewStats.stats.unassignedFaces} unassigned faces ·{' '}
              {previewStats.stats.suggestedMatches} suggested matches · {previewStats.faceGroups}{' '}
              groups
            </>
          )}
        </p>
      )}

      <div className="likeness-tuning-actions">
        <button type="button" className="button-primary" onClick={apply}>
          Apply &amp; save
        </button>
        <button type="button" className="button-secondary" onClick={reset}>
          Reset to balanced
        </button>
      </div>
    </div>
  );
}
