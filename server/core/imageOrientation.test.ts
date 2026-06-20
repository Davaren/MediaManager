import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { pickWinner, rotateDecoded, type RotationScore } from './imageOrientation';
import { orientationScoreFromResults } from './ai/sceneClassification';
import type { DecodedImage } from './ai/imageDecode';

function solidDecoded(width: number, height: number, rgba = 255): DecodedImage {
  const data = Buffer.alloc(width * height * 4, rgba);
  return { width, height, data };
}

function score(
  degreesCw: 0 | 90 | 180 | 270,
  scoreValue: number,
  method: 'face' | 'clip',
  maxConfidence: number,
  faceCount = 0,
): RotationScore {
  return { degreesCw, score: scoreValue, method, maxConfidence, faceCount };
}

describe('rotateDecoded', () => {
  it('returns same buffer for 0°', async () => {
    const decoded = solidDecoded(4, 2);
    const result = await rotateDecoded(decoded, 0);
    assert.equal(result.width, 4);
    assert.equal(result.height, 2);
    assert.equal(result.data.equals(decoded.data), true);
  });

  it('swaps dimensions for 90° CW', async () => {
    const decoded = solidDecoded(4, 2);
    const result = await rotateDecoded(decoded, 90);
    assert.equal(result.width, 2);
    assert.equal(result.height, 4);
  });
});

describe('pickWinner', () => {
  it('returns already_upright when 0° wins', () => {
    const result = pickWinner(
      [
        score(0, 2, 'face', 0.9, 2),
        score(90, 1.5, 'face', 0.8, 1),
        score(180, 1, 'face', 0.7, 1),
        score(270, 0.5, 'face', 0.6, 1),
      ],
      true,
    );
    assert.deepEqual(result, { action: 'skip', reason: 'already_upright' });
  });

  it('returns ambiguous when margin is too small', () => {
    const result = pickWinner(
      [
        score(90, 1.0, 'clip', 0.5),
        score(0, 0.95, 'clip', 0.48),
        score(180, 0.2, 'clip', 0.2),
        score(270, 0.1, 'clip', 0.1),
      ],
      false,
    );
    assert.deepEqual(result, { action: 'skip', reason: 'ambiguous' });
  });

  it('returns ambiguous when face confidence is below floor', () => {
    const result = pickWinner(
      [
        score(90, 2, 'face', 0.3, 1),
        score(0, 0.1, 'face', 0.1, 0),
        score(180, 0.05, 'face', 0.05, 0),
        score(270, 0.02, 'face', 0.02, 0),
      ],
      true,
    );
    assert.deepEqual(result, { action: 'skip', reason: 'ambiguous' });
  });

  it('rotates when winner is clear and confident', () => {
    const result = pickWinner(
      [
        score(90, 2.5, 'face', 0.8, 2),
        score(0, 0.2, 'face', 0.2, 0),
        score(180, 0.1, 'face', 0.1, 0),
        score(270, 0.05, 'face', 0.05, 0),
      ],
      true,
    );
    assert.deepEqual(result, {
      action: 'rotate',
      degreesCw: 90,
      method: 'face',
      confidence: 0.8,
    });
  });
});

describe('orientationScoreFromResults', () => {
  it('prefers upright over sideways and upside-down', () => {
    const scoreValue = orientationScoreFromResults([
      { label: 'upright photo', score: 0.7 },
      { label: 'sideways photo', score: 0.4 },
      { label: 'upside down photo', score: 0.2 },
    ]);
    assert.ok(Math.abs(scoreValue - 0.3) < 0.0001);
  });

  it('returns negative when sideways dominates', () => {
    const scoreValue = orientationScoreFromResults([
      { label: 'upright photo', score: 0.2 },
      { label: 'sideways photo', score: 0.8 },
      { label: 'upside down photo', score: 0.1 },
    ]);
    assert.ok(Math.abs(scoreValue - -0.6) < 0.0001);
  });
});
