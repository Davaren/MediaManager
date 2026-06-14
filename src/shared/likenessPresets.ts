import type { AiSettings, LikenessPreset } from './types';
import {
  DEFAULT_CLUSTER_THRESHOLD,
  DEFAULT_FACE_MATCH_MIN_MARGIN,
  DEFAULT_FACE_MATCH_MIN_SCORE,
} from './types';

export interface LikenessValues {
  faceClusterThreshold: number;
  faceMatchMinScore: number;
  faceMatchMinMargin: number;
}

export interface LikenessPresetConfig {
  id: LikenessPreset;
  label: string;
  description: string;
  faceClusterThreshold: number;
  faceMatchMinScore: number;
  faceMatchMinMargin: number;
}

export const LIKENESS_PRESETS: LikenessPresetConfig[] = [
  {
    id: 'strict',
    label: 'Strict',
    description: 'Fewer suggestions; only strong matches',
    faceClusterThreshold: 0.62,
    faceMatchMinScore: 0.55,
    faceMatchMinMargin: 0.15,
  },
  {
    id: 'balanced',
    label: 'Balanced',
    description: 'Default balance of precision and recall',
    faceClusterThreshold: DEFAULT_CLUSTER_THRESHOLD,
    faceMatchMinScore: DEFAULT_FACE_MATCH_MIN_SCORE,
    faceMatchMinMargin: DEFAULT_FACE_MATCH_MIN_MARGIN,
  },
  {
    id: 'lenient',
    label: 'Lenient',
    description: 'More grouping and name suggestions',
    faceClusterThreshold: 0.48,
    faceMatchMinScore: 0.38,
    faceMatchMinMargin: 0.06,
  },
  {
    id: 'custom',
    label: 'Custom',
    description: 'Tune cluster, match score, and margin yourself',
    faceClusterThreshold: DEFAULT_CLUSTER_THRESHOLD,
    faceMatchMinScore: DEFAULT_FACE_MATCH_MIN_SCORE,
    faceMatchMinMargin: DEFAULT_FACE_MATCH_MIN_MARGIN,
  },
];

const VALUE_EPSILON = 0.005;

function nearlyEqual(a: number, b: number): boolean {
  return Math.abs(a - b) < VALUE_EPSILON;
}

export function getLikenessPresetConfig(preset: LikenessPreset): LikenessPresetConfig {
  return LIKENESS_PRESETS.find((p) => p.id === preset) ?? LIKENESS_PRESETS[1];
}

export function likenessValuesFromSettings(settings: Partial<AiSettings>): LikenessValues {
  return {
    faceClusterThreshold: settings.faceClusterThreshold ?? DEFAULT_CLUSTER_THRESHOLD,
    faceMatchMinScore: settings.faceMatchMinScore ?? DEFAULT_FACE_MATCH_MIN_SCORE,
    faceMatchMinMargin: settings.faceMatchMinMargin ?? DEFAULT_FACE_MATCH_MIN_MARGIN,
  };
}

export function likenessValuesFromPreset(preset: LikenessPreset): LikenessValues {
  const config = getLikenessPresetConfig(preset);
  return {
    faceClusterThreshold: config.faceClusterThreshold,
    faceMatchMinScore: config.faceMatchMinScore,
    faceMatchMinMargin: config.faceMatchMinMargin,
  };
}

export function likenessValuesMatchPreset(values: LikenessValues, preset: LikenessPreset): boolean {
  if (preset === 'custom') return false;
  const expected = likenessValuesFromPreset(preset);
  return (
    nearlyEqual(values.faceClusterThreshold, expected.faceClusterThreshold) &&
    nearlyEqual(values.faceMatchMinScore, expected.faceMatchMinScore) &&
    nearlyEqual(values.faceMatchMinMargin, expected.faceMatchMinMargin)
  );
}

export function detectLikenessPreset(settings: Partial<AiSettings>): LikenessPreset {
  const values = likenessValuesFromSettings(settings);
  if (
    settings.likenessPreset &&
    settings.likenessPreset !== 'custom' &&
    likenessValuesMatchPreset(values, settings.likenessPreset)
  ) {
    return settings.likenessPreset;
  }
  for (const preset of LIKENESS_PRESETS) {
    if (preset.id !== 'custom' && likenessValuesMatchPreset(values, preset.id)) {
      return preset.id;
    }
  }
  return 'custom';
}

export function likenessSettingsPatch(
  preset: LikenessPreset,
  values?: LikenessValues,
): Pick<AiSettings, 'likenessPreset' | 'faceClusterThreshold' | 'faceMatchMinScore' | 'faceMatchMinMargin'> {
  const resolved = preset === 'custom' && values ? values : likenessValuesFromPreset(preset);
  return {
    likenessPreset: preset,
    faceClusterThreshold: resolved.faceClusterThreshold,
    faceMatchMinScore: resolved.faceMatchMinScore,
    faceMatchMinMargin: resolved.faceMatchMinMargin,
  };
}
