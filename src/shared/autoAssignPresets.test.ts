import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  autoAssignSettingsPatch,
  autoAssignValuesFromPreset,
  detectAutoAssignPreset,
} from './autoAssignPresets';
import { DEFAULT_AI_SETTINGS } from './types';

describe('autoAssignPresets', () => {
  it('detects strict from default settings', () => {
    assert.equal(detectAutoAssignPreset(DEFAULT_AI_SETTINGS), 'strict');
  });

  it('detects balanced and lenient value pairs', () => {
    const balanced = autoAssignValuesFromPreset('balanced');
    assert.equal(
      detectAutoAssignPreset({
        faceAutoAssignMinScore: balanced.faceAutoAssignMinScore,
        faceAutoAssignMinMargin: balanced.faceAutoAssignMinMargin,
      }),
      'balanced',
    );

    const lenient = autoAssignValuesFromPreset('lenient');
    assert.equal(
      detectAutoAssignPreset({
        faceAutoAssignMinScore: lenient.faceAutoAssignMinScore,
        faceAutoAssignMinMargin: lenient.faceAutoAssignMinMargin,
      }),
      'lenient',
    );
  });

  it('returns custom for non-matching values', () => {
    assert.equal(
      detectAutoAssignPreset({
        faceAutoAssignMinScore: 0.42,
        faceAutoAssignMinMargin: 0.09,
      }),
      'custom',
    );
  });

  it('autoAssignSettingsPatch applies preset values', () => {
    const patch = autoAssignSettingsPatch('balanced');
    assert.equal(patch.faceAutoAssignPreset, 'balanced');
    assert.equal(patch.faceAutoAssignMinScore, 0.48);
    assert.equal(patch.faceAutoAssignMinMargin, 0.12);
  });
});
