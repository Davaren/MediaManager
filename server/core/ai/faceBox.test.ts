import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { isValidFaceBox, normalizeFaceBox, sanitizeFaceDetections } from './faceBox';

describe('isValidFaceBox', () => {
  it('rejects null coordinates', () => {
    assert.equal(isValidFaceBox({ x: null as unknown as number, y: 0, w: 0.2, h: 0.2 }), false);
  });

  it('accepts a normal face box', () => {
    assert.equal(isValidFaceBox({ x: 0.2, y: 0.3, w: 0.15, h: 0.2 }), true);
  });

  it('rejects full-image boxes', () => {
    assert.equal(isValidFaceBox({ x: 0, y: 0, w: 0.95, h: 0.95 }), false);
  });
});

describe('sanitizeFaceDetections', () => {
  it('drops invalid detections and caps count', () => {
    const input = Array.from({ length: 40 }, (_, i) => ({
      box: { x: (i % 8) * 0.11, y: Math.floor(i / 8) * 0.11, w: 0.08, h: 0.08 },
      confidence: 1 - i * 0.01,
    }));
    input.push({ box: { x: NaN, y: 0, w: 0.2, h: 0.2 }, confidence: 0.99 });
    const kept = sanitizeFaceDetections(input, 5);
    assert.equal(kept.length, 5);
    assert.ok(kept.every((d) => isValidFaceBox(d.box)));
  });
});

describe('normalizeFaceBox', () => {
  it('clamps to minimum size', () => {
    const box = normalizeFaceBox({ x: 0.5, y: 0.5, w: 0.001, h: 0.001 });
    assert.ok(box.w >= 0.01);
    assert.ok(box.h >= 0.01);
  });
});
