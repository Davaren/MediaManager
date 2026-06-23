import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
  maxSelectedReferencePhotos,
} from '../../../src/shared/generationReference.js';
import {
  layoutGenerationReferences,
  countDefinedSlots,
  hasMultiReferenceLayout,
} from './generationReferenceLayout.js';

describe('generationReferenceLayout', () => {
  it('exports selection limits', () => {
    assert.equal(MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR, 6);
    assert.equal(MAX_SELECTED_REFERENCE_PHOTOS_NO_AVATAR, 7);
    assert.equal(maxSelectedReferencePhotos({ personInScope: true, avatarAvailable: true }), 6);
    assert.equal(maxSelectedReferencePhotos({ personInScope: true, avatarAvailable: false }), 7);
    assert.equal(maxSelectedReferencePhotos({ personInScope: false, avatarAvailable: false }), 7);
  });

  it('0 selected with avatar fills edit[0] full-frame and ip[0] portrait', () => {
    const layout = layoutGenerationReferences({
      avatarPortraitBase64: 'avatar-portrait',
      avatarFullFrameBase64: 'avatar-full',
      photoIds: [],
      photoFullFrameBase64: [],
      photoPortraitBase64: [],
      personInScope: true,
      personId: 'p1',
      personName: 'Darren',
    });
    assert.equal(layout.editImages[0], 'avatar-full');
    assert.equal(layout.editImages[1], undefined);
    assert.equal(layout.ipAdapterImages[0], 'avatar-portrait');
    assert.equal(layout.ipAdapterImages[1], undefined);
    assert.equal(layout.personId, 'p1');
  });

  it('1 selected puts full-frame on edit1 and avatar on ip1, photo portrait on ip2', () => {
    const layout = layoutGenerationReferences({
      avatarPortraitBase64: 'avatar-portrait',
      avatarFullFrameBase64: 'avatar-full',
      photoIds: ['photo-a'],
      photoFullFrameBase64: ['full-a'],
      photoPortraitBase64: ['portrait-a'],
      personInScope: true,
      personName: 'Darren',
    });
    assert.equal(layout.editImages[0], 'full-a');
    assert.equal(layout.ipAdapterImages[0], 'avatar-portrait');
    assert.equal(layout.ipAdapterImages[1], 'portrait-a');
    assert.equal(layout.ipAdapterImages[2], undefined);
  });

  it('3 selected maps edit 1–3 and ip2–4 with avatar on ip1', () => {
    const layout = layoutGenerationReferences({
      avatarPortraitBase64: 'av',
      photoIds: ['a', 'b', 'c'],
      photoFullFrameBase64: ['f1', 'f2', 'f3'],
      photoPortraitBase64: ['p1', 'p2', 'p3'],
      personInScope: true,
    });
    assert.deepEqual(layout.editImages, ['f1', 'f2', 'f3']);
    assert.equal(layout.ipAdapterImages[0], 'av');
    assert.deepEqual(layout.ipAdapterImages.slice(1), ['p1', 'p2', 'p3']);
  });

  it('6 selected with avatar uses edit 1–3 and overflow portraits on ip2–4', () => {
    const layout = layoutGenerationReferences({
      avatarPortraitBase64: 'av',
      photoIds: ['a', 'b', 'c', 'd', 'e', 'f'],
      photoFullFrameBase64: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6'],
      photoPortraitBase64: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'],
      personInScope: true,
    });
    assert.deepEqual(layout.editImages, ['f1', 'f2', 'f3']);
    assert.equal(layout.ipAdapterImages[0], 'av');
    assert.deepEqual(layout.ipAdapterImages.slice(1), ['p4', 'p5', 'p6']);
    assert.equal(countDefinedSlots(layout.editImages) + countDefinedSlots(layout.ipAdapterImages), 7);
  });

  it('no avatar shifts photo portraits to ip1–3 for up to 3 photos', () => {
    const layout = layoutGenerationReferences({
      photoIds: ['a', 'b'],
      photoFullFrameBase64: ['f1', 'f2'],
      photoPortraitBase64: ['p1', 'p2'],
      personInScope: true,
    });
    assert.equal(layout.ipAdapterImages[0], 'p1');
    assert.equal(layout.ipAdapterImages[1], 'p2');
  });

  it('7 selected without person spreads across edit and IP slots', () => {
    const layout = layoutGenerationReferences({
      photoIds: ['a', 'b', 'c', 'd', 'e', 'f', 'g'],
      photoFullFrameBase64: ['f1', 'f2', 'f3', 'f4', 'f5', 'f6', 'f7'],
      photoPortraitBase64: [],
      personInScope: false,
    });
    assert.deepEqual(layout.editImages, ['f1', 'f2', 'f3']);
    assert.deepEqual(layout.ipAdapterImages, ['f4', 'f5', 'f6', 'f7']);
    assert.equal(countDefinedSlots(layout.editImages) + countDefinedSlots(layout.ipAdapterImages), 7);
  });

  it('no person with 1 photo uses edit slot only', () => {
    const layout = layoutGenerationReferences({
      photoIds: ['a'],
      photoFullFrameBase64: ['f1'],
      photoPortraitBase64: ['p1'],
      personInScope: false,
    });
    assert.equal(layout.editImages[0], 'f1');
    assert.equal(layout.ipAdapterImages[0], undefined);
  });

  it('detects multi-ref layout', () => {
    const single = layoutGenerationReferences({
      avatarPortraitBase64: 'av',
      avatarFullFrameBase64: 'avf',
      photoIds: [],
      photoFullFrameBase64: [],
      photoPortraitBase64: [],
      personInScope: true,
    });
    assert.equal(hasMultiReferenceLayout(single), true);
    assert.equal(countDefinedSlots(single.ipAdapterImages), 1);
  });
});
