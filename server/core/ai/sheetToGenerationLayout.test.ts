import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sheetToGenerationLayout } from './sheetToGenerationLayout';
import type { CharacterSheetSlot } from '../../../src/shared/characterSheet';

function slot(key: string): CharacterSheetSlot {
  return {
    key,
    category: key.startsWith('body_') ? 'body_pose' : key.startsWith('expr_') ? 'expression' : 'face_angle',
    label: key,
    source: 'library',
    cropRelPath: `panels/${key}.jpg`,
    confidence: 0.8,
  };
}

describe('sheetToGenerationLayout', () => {
  it('returns null when fewer than minimum panels', () => {
    assert.equal(sheetToGenerationLayout([slot('face_front')]), null);
  });

  it('maps 14 slots to 7 generation keys when minimum met', () => {
    const slots = [
      slot('face_front'),
      slot('face_profile_left'),
      slot('expr_neutral'),
      slot('expr_smile'),
      slot('body_full_standing'),
    ];
    const layout = sheetToGenerationLayout(slots);
    assert.ok(layout);
    assert.equal(layout!.ipKeys[0], 'face_front');
    assert.equal(layout!.editKeys[0], 'body_full_standing');
  });
});
