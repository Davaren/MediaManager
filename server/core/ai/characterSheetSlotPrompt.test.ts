import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { buildCharacterSheetSlotPrompt } from './characterSheetSlotPrompt';
import { getCharacterSheetSlotDefinition } from './characterSheetSlots';

describe('characterSheetSlotPrompt', () => {
  it('includes pose spec and backdrop', () => {
    const def = getCharacterSheetSlotDefinition('face_front')!;
    const { prompt, negativePrompt } = buildCharacterSheetSlotPrompt(def, {
      backdrop: 'neutral_gray',
      clothingPreset: 'form_fitting_neutral',
    });
    assert.match(prompt, /Head forward/);
    assert.match(prompt, /gray studio backdrop/);
    assert.match(negativePrompt, /busy background/);
  });
});
