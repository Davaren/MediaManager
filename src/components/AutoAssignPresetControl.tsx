import type { AiSettings, AutoAssignPreset } from '../shared/types';
import {
  detectAutoAssignPreset,
  getAutoAssignPresetConfig,
  AUTO_ASSIGN_PRESETS,
  autoAssignValuesFromSettings,
  type AutoAssignValues,
} from '../shared/autoAssignPresets';
import {
  DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
} from '../shared/types';
import SegmentedControl from './ui/SegmentedControl';

const PRESET_OPTIONS = AUTO_ASSIGN_PRESETS.map((p) => ({ value: p.id, label: p.label }));

interface Props {
  values: AutoAssignValues;
  preset: AutoAssignPreset;
  onPresetChange: (preset: AutoAssignPreset, values: AutoAssignValues) => void;
  onValuesChange: (values: AutoAssignValues) => void;
  disabled?: boolean;
  useSliders?: boolean;
  className?: string;
  onValuesBlur?: () => void;
}

export function autoAssignStateFromSettings(settings: Partial<AiSettings>): {
  preset: AutoAssignPreset;
  values: AutoAssignValues;
} {
  const values = autoAssignValuesFromSettings(settings);
  const preset = settings.faceAutoAssignPreset ?? detectAutoAssignPreset(settings);
  return { preset, values };
}

export default function AutoAssignPresetControl({
  values,
  preset,
  onPresetChange,
  onValuesChange,
  disabled = false,
  useSliders = true,
  className,
  onValuesBlur,
}: Props) {
  const activeConfig = getAutoAssignPresetConfig(preset);
  const isCustom = preset === 'custom';

  const updateValue = (patch: Partial<AutoAssignValues>) => {
    onValuesChange({ ...values, ...patch });
  };

  const commitValues = () => {
    onValuesBlur?.();
  };

  const sliders = (
    <>
      <label className="metadata-field">
        <span>Min score ({DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE} default)</span>
        <input
          type="range"
          min={0.3}
          max={0.9}
          step={0.01}
          value={values.faceAutoAssignMinScore}
          disabled={disabled}
          onChange={(e) => updateValue({ faceAutoAssignMinScore: parseFloat(e.target.value) })}
          onPointerUp={commitValues}
        />
        <span className="likeness-value">{values.faceAutoAssignMinScore.toFixed(2)}</span>
      </label>

      <label className="metadata-field">
        <span>Min margin ({DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN} default)</span>
        <input
          type="range"
          min={0}
          max={0.3}
          step={0.01}
          value={values.faceAutoAssignMinMargin}
          disabled={disabled}
          onChange={(e) => updateValue({ faceAutoAssignMinMargin: parseFloat(e.target.value) })}
          onPointerUp={commitValues}
        />
        <span className="likeness-value">{values.faceAutoAssignMinMargin.toFixed(2)}</span>
      </label>
    </>
  );

  const numberInputs = (
    <>
      <label className="metadata-field">
        <span>Min score ({DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE} default)</span>
        <input
          type="number"
          min={0}
          max={1}
          step={0.01}
          value={values.faceAutoAssignMinScore}
          disabled={disabled}
          onChange={(e) => updateValue({ faceAutoAssignMinScore: parseFloat(e.target.value) || 0 })}
          onBlur={onValuesBlur}
        />
      </label>

      <label className="metadata-field">
        <span>Min margin ({DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN} default)</span>
        <input
          type="number"
          min={0}
          max={1}
          step={0.01}
          value={values.faceAutoAssignMinMargin}
          disabled={disabled}
          onChange={(e) => updateValue({ faceAutoAssignMinMargin: parseFloat(e.target.value) || 0 })}
          onBlur={onValuesBlur}
        />
      </label>
    </>
  );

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
          const config = getAutoAssignPresetConfig(next);
          onPresetChange(next, {
            faceAutoAssignMinScore: config.faceAutoAssignMinScore,
            faceAutoAssignMinMargin: config.faceAutoAssignMinMargin,
          });
        }}
        aria-label="Auto-assign preset"
      />
      <p className="likeness-preset-description">{activeConfig.description}</p>

      {!useSliders && !isCustom && (
        <p className="metadata-hint likeness-preset-summary">
          Score {values.faceAutoAssignMinScore.toFixed(2)} · Margin{' '}
          {values.faceAutoAssignMinMargin.toFixed(2)}
        </p>
      )}

      {useSliders ? sliders : isCustom ? numberInputs : null}
    </div>
  );
}
