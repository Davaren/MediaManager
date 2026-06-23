import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  MAX_SELECTED_REFERENCE_PHOTOS,
  MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR,
  maxSelectedReferencePhotos,
  tooManySelectedReply,
} from '../../../src/shared/generationReference.js';
import { countGuardPhotoIds } from './generationReferenceResolve.js';

describe('generationReferenceResolve', () => {
  it('countGuardPhotoIds enforces dynamic max', () => {
    assert.equal(countGuardPhotoIds([], 7).ok, true);
    assert.equal(countGuardPhotoIds(Array.from({ length: 7 }, (_, i) => `p${i}`), 7).ok, true);
    assert.ok('error' in countGuardPhotoIds(Array.from({ length: 8 }, (_, i) => `p${i}`), 7));
  });

  it('tooManySelectedReply uses provided max', () => {
    assert.match(
      tooManySelectedReply(8, MAX_SELECTED_REFERENCE_PHOTOS),
      /at most 7/,
    );
    assert.match(
      tooManySelectedReply(7, MAX_SELECTED_REFERENCE_PHOTOS_WITH_AVATAR),
      /at most 6/,
    );
  });

  it('maxSelectedReferencePhotos follows avatar policy', () => {
    assert.equal(
      maxSelectedReferencePhotos({ personInScope: true, avatarAvailable: true }),
      6,
    );
    assert.equal(
      maxSelectedReferencePhotos({ personInScope: true, avatarAvailable: false }),
      7,
    );
    assert.equal(
      maxSelectedReferencePhotos({ personInScope: false, avatarAvailable: false }),
      7,
    );
  });
});
