import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  avatarCropBoxToPixels,
  defaultAvatarCropBox,
  defaultAvatarCropPixels,
  isValidAvatarCropBox,
  moveSquareCrop,
  resizeSquareCrop,
} from '../../../src/shared/avatarCrop';

describe('avatarCrop', () => {
  const faceBox = { x: 0.3, y: 0.2, w: 0.2, h: 0.25 };
  const imgW = 1000;
  const imgH = 800;

  it('default portrait crop is larger than a tight face pad and square in pixels', () => {
    const portrait = defaultAvatarCropPixels(faceBox, imgW, imgH);
    assert.equal(portrait.width, portrait.height);
    assert.ok(portrait.width > faceBox.w * imgW * 1.5);
    assert.ok(portrait.top < faceBox.y * imgH);
  });

  it('defaultAvatarCropBox round-trips through pixel conversion', () => {
    const box = defaultAvatarCropBox(faceBox, imgW, imgH);
    const px = avatarCropBoxToPixels(box, imgW, imgH);
    assert.equal(px.width, px.height);
    assert.ok(isValidAvatarCropBox(box, imgW, imgH));
  });

  it('moveSquareCrop keeps crop inside image bounds', () => {
    const start = defaultAvatarCropBox(faceBox, imgW, imgH);
    const moved = moveSquareCrop(start, 0.5, 0.5, imgW, imgH);
    assert.ok(isValidAvatarCropBox(moved, imgW, imgH));
    assert.ok(moved.x <= 1 - moved.w);
    assert.ok(moved.y <= 1 - moved.h);
  });

  it('resizeSquareCrop from se handle increases size', () => {
    const start = defaultAvatarCropBox(faceBox, imgW, imgH);
    const startPx = avatarCropBoxToPixels(start, imgW, imgH);
    const resized = resizeSquareCrop(
      start,
      'se',
      { x: start.x + start.w + 0.05, y: start.y + start.h + 0.05 },
      imgW,
      imgH,
    );
    const resizedPx = avatarCropBoxToPixels(resized, imgW, imgH);
    assert.ok(resizedPx.width >= startPx.width);
    assert.equal(resizedPx.width, resizedPx.height);
  });
});
