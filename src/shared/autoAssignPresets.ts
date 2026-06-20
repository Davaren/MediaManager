import type { AiSettings, AutoAssignPreset } from './types';
import {
  DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
} from './types';

export interface AutoAssignValues {
  faceAutoAssignMinScore: number;
  faceAutoAssignMinMargin: number;
}

export interface AutoAssignPresetConfig {
  id: AutoAssignPreset;
  label: string;
  description: string;
  faceAutoAssignMinScore: number;
  faceAutoAssignMinMargin: number;
}

export const AUTO_ASSIGN_PRESETS: AutoAssignPresetConfig[] = [
  {
    id: 'strict',
    label: 'Strict',
    description: 'Fewer auto-assignments; only strong matches',
    faceAutoAssignMinScore: 0.55,
    faceAutoAssignMinMargin: 0.18,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Default balance of precision and recall',
    faceAutoAssignMinScore: 0.48,
    faceAutoAssignMinMargin: 0.12,
  },
  {
    id: 'lenient',
    label: 'Lenient',
    description: 'More auto-assignments; weaker matches allowed',
    faceAutoAssignMinScore: 0.38,
    faceAutoAssignMinMargin: 0.06,
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Tune min score and margin yourself',
    faceAutoAssignMinScore: DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
    faceAutoAssignMinMargin: DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  },
];

const VALUE_EPSILON = 0.005;

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < VALUE_EPSILON;
}

export function getAutoAssignPresetConfig(preset: AutoAssignPreset): AutoAssignPresetConfig {
  return AUTO_ASSIGN_PRESETS.find((p) => p.id === preset) ?? AUTO_ASSIGN_PRESETS[0];
}

export function autoAssignValuesFromSettings(settings: Partial<AiSettings>): AutoAssignValues {
  return {
    faceAutoAssignMinScore: settings.faceAutoAssignMinScore ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_SCORE,
    faceAutoAssignMinMargin: settings.faceAutoAssignMinMargin ?? DEFAULT_FACE_AUTO_ASSIGN_MIN_MARGIN,
  };
}

export function autoAssignValuesFromPreset(preset: AutoAssignPreset): AutoAssignValues {
  const config = getAutoAssignPresetConfig(preset);
  return {
    faceAutoAssignMinScore: config.faceAutoAssignMinScore,
    faceAutoAssignMinMargin: config.faceAutoAssignMinMargin,
  };
}

export function autoAssignValuesMatchPreset(values: AutoAssignValues, preset: AutoAssignPreset): boolean {
  if (preset === 'custom') return false;
  const expected = autoAssignValuesFromPreset(preset);
  return (
    nearlyEqual(values.faceAutoAssignMinScore, expected.faceAutoAssignMinScore) &&
    nearlyEqual(values.faceAutoAssignMinMargin, expected.faceAutoAssignMinMargin)
  );
}

export function detectAutoAssignPreset(settings: Partial<AiSettings>): AutoAssignPreset {
  const values = autoAssignValuesFromSettings(settings);
  if (
    settings.faceAutoAssignPreset &&
    settings.faceAutoAssignPreset !== 'custom' &&
    autoAssignValuesMatchPreset(values, settings.faceAutoAssignPreset)
  ) {
    return settings.faceAutoAssignPreset;
  }
  for (const preset of AUTO_ASSIGN_PRESETS) {
    if (preset.id !== 'custom' && autoAssignValuesMatchPreset(values, preset.id)) {
      return preset.id;
    }
  }
  return 'custom';
}

export function autoAssignSettingsPatch(
  preset: AutoAssignPreset,
  values?: AutoAssignValues,
): Pick<AiSettings, 'faceAutoAssignPreset' | 'faceAutoAssignMinScore' | 'faceAutoAssignMinMargin'> {
  const resolved = preset === 'custom' && values ? values : autoAssignValuesFromPreset(preset);
  return {
    faceAutoAssignPreset: preset,
    faceAutoAssignMinScore: resolved.faceAutoAssignMinScore,
    faceAutoAssignMinMargin: resolved.faceAutoAssignMinMargin,
  };
}
