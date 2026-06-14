import type { AiSettings, LikenessPreset } from '../shared/types';
import {
  detectLikenessPreset,
  getLikenessPresetConfig,
  LIKENESS_PRESETS,
  likenessValuesFromSettings,
  type LikenessValues,
} from '../shared/likenessPresets';
import {
  DEFAULT_CLUSTER_THRESHOLD,
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
} from '../shared/types';
import SegmentedControl from './ui/SegmentedControl';

const PRESET_OPTIONS = LIKENESS_PRESETS.map((p) => ({ value: p.id, label: p.label }));

interface Props {
  values: LikenessValues;
  preset: LikenessPreset;
  onPresetChange: (preset: LikenessPreset, values: LikenessValues) => void;
  onValuesChange: (values: LikenessValues) => void;
  disabled?: boolean;
  useSliders?: boolean;
  className?: string;
  onValuesBlur?: () => void;
}

export function likenessStateFromSettings(settings: Partial<AiSettings>): {
  preset: LikenessPreset;
  values: LikenessValues;
} {
  const values = likenessValuesFromSettings(settings);
  const preset = settings.likenessPreset ?? detectLikenessPreset(settings);
  return { preset, values };
}

export default function LikenessPresetControl({
  values,
  preset,
  onPresetChange,
  onValuesChange,
  disabled = false,
  useSliders = true,
  className,
  onValuesBlur,
}: Props) {
  const activeConfig = getLikenessPresetConfig(preset);
  const isCustom = preset === 'custom';

  const updateValue = (patch: Partial<LikenessValues>) => {
    onValuesChange({ ...values, ...patch });
  };

  return (
    <div className={['likeness-preset-control', className].filter(Boolean).join(' ')}>
      <SegmentedControl
        value={preset}
        options={PRESET_OPTIONS}
        onChange={(next) => {
          if (next === 'custom') {
            onPresetChange('custom', values);
            return;
          }
          const config = getLikenessPresetConfig(next);
          onPresetChange(next, {
            faceClusterThreshold: config.faceClusterThreshold,
            faceMatchMinScore: config.faceMatchMinScore,
            faceMatchMinMargin: config.faceMatchMinMargin,
          });
        }}
        aria-label="Likeness preset"
      />
      <p className="likeness-preset-description">{activeConfig.description}</p>

      {!isCustom && (
        <p className="metadata-hint likeness-preset-summary">
          Cluster {values.faceClusterThreshold.toFixed(2)} · Match {values.faceMatchMinScore.toFixed(2)} ·
          Margin {values.faceMatchMinMargin.toFixed(2)}
        </p>
      )}

      {isCustom &&
        (useSliders ? (
          <>
            <label className="metadata-field">
              <span>Cluster similarity ({DEFAULT_CLUSTER_THRESHOLD} default)</span>
              <input
                type="range"
                min={0.3}
                max={0.9}
                step={0.01}
                value={values.faceClusterThreshold}
                disabled={disabled}
                onChange={(e) =>
                  updateValue({ faceClusterThreshold: parseFloat(e.target.value) })
                }
              />
              <span className="likeness-value">{values.faceClusterThreshold.toFixed(2)}</span>
            </label>

            <label className="metadata-field">
              <span>Match min score ({DEFAULT_FACE_MATCH_MIN_SCORE} default)</span>
              <input
                type="range"
                min={0.2}
                max={0.9}
                step={0.01}
                value={values.faceMatchMinScore}
                disabled={disabled}
                onChange={(e) => updateValue({ faceMatchMinScore: parseFloat(e.target.value) })}
              />
              <span className="likeness-value">{values.faceMatchMinScore.toFixed(2)}</span>
            </label>

            <label className="metadata-field">
              <span>Match min margin ({DEFAULT_FACE_MATCH_MIN_MARGIN} default)</span>
              <input
                type="range"
                min={0}
                max={0.3}
                step={0.01}
                value={values.faceMatchMinMargin}
                disabled={disabled}
                onChange={(e) => updateValue({ faceMatchMinMargin: parseFloat(e.target.value) })}
              />
              <span className="likeness-value">{values.faceMatchMinMargin.toFixed(2)}</span>
            </label>
          </>
        ) : (
          <>
            <label className="metadata-field">
              <span>Match min score ({DEFAULT_FACE_MATCH_MIN_SCORE} default)</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={values.faceMatchMinScore}
                disabled={disabled}
                onChange={(e) =>
                  updateValue({ faceMatchMinScore: parseFloat(e.target.value) || 0 })
                }
                onBlur={onValuesBlur}
              />
            </label>

            <label className="metadata-field">
              <span>Match min margin ({DEFAULT_FACE_MATCH_MIN_MARGIN} default)</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={values.faceMatchMinMargin}
                disabled={disabled}
                onChange={(e) =>
                  updateValue({ faceMatchMinMargin: parseFloat(e.target.value) || 0 })
                }
                onBlur={onValuesBlur}
              />
            </label>

            <label className="metadata-field">
              <span>Cluster similarity ({DEFAULT_CLUSTER_THRESHOLD} default)</span>
              <input
                type="number"
                min={0}
                max={1}
                step={0.01}
                value={values.faceClusterThreshold}
                disabled={disabled}
                onChange={(e) =>
                  updateValue({ faceClusterThreshold: parseFloat(e.target.value) || 0 })
                }
                onBlur={onValuesBlur}
              />
            </label>
          </>
        ))}
    </div>
  );
}
