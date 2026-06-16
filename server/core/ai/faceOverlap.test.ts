import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { dedupeOverlappingFaces, faceBoxIoU, hasOverlappingFaceBoxes } from './faceOverlap';
import type { FaceBox } from '../../../src/shared/types';

describe('faceBoxIoU', () => {
  it('returns 1 for identical boxes', () => {
    const box: FaceBox = { x: 0.1, y: 0.2, w: 0.3, h: 0.4 };
    assert.ok(Math.abs(faceBoxIoU(box, box) - 1) < 1e-9);
  });

  it('returns 0 for non-overlapping boxes', () => {
    const a: FaceBox = { x: 0, y: 0, w: 0.2, h: 0.2 };
    const b: FaceBox = { x: 0.5, y: 0.5, w: 0.2, h: 0.2 };
    assert.equal(faceBoxIoU(a, b), 0);
  });
});

describe('hasOverlappingFaceBoxes', () => {
  it('detects high-overlap pairs', () => {
    const faces = [
      { box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, confidence: 0.9 },
      { box: { x: 0.12, y: 0.12, w: 0.3, h: 0.3 }, confidence: 0.8 },
    ];
    assert.equal(hasOverlappingFaceBoxes(faces, 0.4), true);
  });
});

describe('dedupeOverlappingFaces', () => {
  it('keeps the higher-confidence face', () => {
    const faces = [
      { box: { x: 0.1, y: 0.1, w: 0.3, h: 0.3 }, confidence: 0.9 },
      { box: { x: 0.12, y: 0.12, w: 0.3, h: 0.3 }, confidence: 0.5 },
    ];
    const kept = dedupeOverlappingFaces(faces, 0.4);
    assert.equal(kept.length, 1);
    assert.equal(kept[0].confidence, 0.9);
  });
});
